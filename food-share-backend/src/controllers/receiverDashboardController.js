import { asyncHandler } from '../utils/asyncHandler.js'
import { ApiResponse } from '../utils/ApiResponse.js'
import { ApiError } from '../utils/ApiError.js'
import { User } from '../models/User.js'
import { ReceiverProfile } from '../models/ReceiverProfile.js'
import { FoodDonation } from '../models/FoodDonation.js'
import { FoodRequest } from '../models/FoodRequest.js'
import { Exchange } from '../models/Exchange.js'
import { OrderIssue } from '../models/OrderIssue.js'
import { Notification } from '../models/Notification.js'
import { DonorProfile } from '../models/DonorProfile.js'
import { VolunteerProfile } from '../models/VolunteerProfile.js'
import { syncVolunteerRating } from './volunteerController.js'
import { createDonorNotification } from '../utils/notificationService.js'
import { autoCancelExpiredDonationsAndExchanges } from '../utils/expiryManager.js'
import {
  calculateRoadDistanceKm,
  geocodeAddress,
  ensureAccurateProfileCoords,
  resolveProfileLocationUpdate,
  validateLatLng,
} from '../utils/googleMapsService.js'
import {
  extractAuthorizedStageCode,
  sanitizeExchangeCodes,
} from '../utils/handoverVerification.js'

function getExchangeQuantitySummary(ex) {
  if (!ex) return { isBasket: false, totalUnits: 1, unit: 'Servings', title: 'Food Donation' }
  const items = Array.isArray(ex.items) ? ex.items : []
  const isBasket = items.length > 1 || ex.isBasket === true

  if (isBasket) {
    const totalUnits = items.reduce((sum, it) => sum + (Number(it.requestedQuantity) || 1), 0)
    return {
      isBasket: true,
      totalUnits,
      unit: 'Items',
      title: 'Combined Items',
    }
  }

  const singleItem = items[0]
  const qty =
    Number(singleItem?.requestedQuantity) ||
    Number(ex.request?.requestedQuantity) ||
    Number(ex.donation?.initialQuantity) ||
    Number(ex.donation?.quantity) ||
    Number(ex.donation?.servings) ||
    1
  const unit =
    singleItem?.requestedUnit ||
    ex.request?.requestedUnit ||
    ex.donation?.unit ||
    'Servings'
  const title =
    singleItem?.title ||
    ex.donation?.title ||
    'Food Donation'

  return {
    isBasket: false,
    totalUnits: qty,
    unit,
    title,
  }
}

const safeCreateNotification = async (payload) => {
  try {
    await Notification.create(payload)
  } catch (err) {
    console.error('Failed to create notification:', err.message)
  }
}

// Haversine formula to compute distance in kilometers between two coordinates
export function calculateDistanceKm(lat1, lon1, lat2, lon2) {
  if (
    lat1 == null ||
    lon1 == null ||
    lat2 == null ||
    lon2 == null ||
    lat1 === '' ||
    lon1 === '' ||
    lat2 === '' ||
    lon2 === ''
  ) {
    return null
  }
  const nLat1 = Number(lat1)
  const nLon1 = Number(lon1)
  const nLat2 = Number(lat2)
  const nLon2 = Number(lon2)

  if (isNaN(nLat1) || isNaN(nLon1) || isNaN(nLat2) || isNaN(nLon2)) return null
  if (nLat1 < -90 || nLat1 > 90 || nLat2 < -90 || nLat2 > 90) return null
  if (nLon1 < -180 || nLon1 > 180 || nLon2 < -180 || nLon2 > 180) return null

  const R = 6371 // Earth radius in kilometers
  const dLat = ((nLat2 - nLat1) * Math.PI) / 180
  const dLon = ((nLon2 - nLon1) * Math.PI) / 180
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((nLat1 * Math.PI) / 180) *
      Math.cos((nLat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  const distance = R * c
  return distance
}

export function formatDistanceKm(distanceKm) {
  if (distanceKm == null || isNaN(distanceKm)) {
    return 'Distance unavailable'
  }
  if (distanceKm > 0 && distanceKm < 0.1) {
    return 'Less than 0.1 km away'
  }
  if (distanceKm === 0) {
    return 'Less than 0.1 km away'
  }
  return `${(Math.round(distanceKm * 10) / 10).toFixed(1)} km away`
}

// 1. GET /api/receiver/dashboard
export const getReceiverDashboard = asyncHandler(async (req, res) => {
  const userId = req.user._id

  // Auto-cancel any expired donations or active runs where food expired
  await autoCancelExpiredDonationsAndExchanges()

  // Ensure receiver profile exists
  let profile = await ReceiverProfile.findOne({ user: userId })
  if (!profile) {
    profile = await ReceiverProfile.create({
      user: userId,
      organizationName: req.user.fullName ? `${req.user.fullName}'s Organization` : 'Receiver Organization',
      contactPerson: req.user.fullName || 'Receiver Contact',
      organizationAddress: req.user.city ? `${req.user.city}, CA` : '87 Elm Street, Downtown, CA 90210',
      storageCapacity: 'Refrigerated & Dry',
      operatingHours: '08:00 - 18:00',
      phone: req.user.phone || '+1 (555) 280-4400',
      email: req.user.email || 'receiver@foodshare.org',
    })
  }

  // 1. Meals Received from completed orders in the current week (last 7 days)
  const sevenDaysAgo = new Date()
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7)

  const completedRecent = await Exchange.find({
    receiver: userId,
    status: { $in: ['completed', 'delivered'] },
    updatedAt: { $gte: sevenDaysAgo },
  }).populate('donation').populate('request', 'requestedQuantity requestedUnit')

  const mealsReceived = completedRecent.reduce((acc, curr) => {
    const { totalUnits } = getExchangeQuantitySummary(curr)
    return acc + (Number(totalUnits) || 0)
  }, 0)

  const inProgressStatuses = [
    'accepted',
    'ready_for_pickup',
    'awaiting_donor_pickup',
    'searching_for_volunteer',
    'volunteer_assigned',
    'picked_up_by_volunteer',
    'picked_up',
    'out_for_delivery',
    'awaiting_receiver_delivery',
    'in_transit',
  ]

  // 2. Active Deliveries count (ongoing exchanges)
  const activeDeliveries = await Exchange.countDocuments({
    receiver: userId,
    status: { $in: inProgressStatuses },
  })

  // 3. Pending Requests count (awaiting donor approval)
  const pendingRequests = await FoodRequest.countDocuments({
    receiver: userId,
    status: 'pending',
  })

  // 4. Volunteer Assistance count (active volunteer-assisted exchanges)
  const volunteerAssistance = await Exchange.countDocuments({
    receiver: userId,
    deliveryType: 'volunteer_delivery',
    status: { $in: inProgressStatuses },
  })

  // Active Delivery Tracking Card (find the top active exchange)
  let activeDelivery = await Exchange.findOne({
    receiver: userId,
    status: { $in: inProgressStatuses },
  })
    .select('+verification.delivery.codeEncrypted +pickupCode +deliveryCode')
    .populate('donation')
    .populate('items.donation')
    .populate('donor', 'fullName city phone organizationName')
    .populate('volunteer', 'fullName phone')
    .sort({ updatedAt: -1 })

  // If no ongoing active delivery, check the receiver's most recent exchange:
  // ONLY show cancelled state if the receiver's actual most recent exchange was cancelled!
  // If the latest order was completed, do NOT show an old cancelled order from history.
  let latestCancelledDelivery = null
  let latestCompletedDelivery = null

  if (!activeDelivery) {
    const mostRecentExchange = await Exchange.findOne({ receiver: userId })
      .populate('donation')
      .populate('items.donation')
      .populate('donor', 'fullName organizationName')
      .sort({ updatedAt: -1 })

    if (mostRecentExchange) {
      if (mostRecentExchange.status === 'cancelled') {
        const twelveHoursAgo = new Date(Date.now() - 12 * 60 * 60 * 1000)
        if (new Date(mostRecentExchange.updatedAt) >= twelveHoursAgo) {
          const lastCancelledTimeline = (mostRecentExchange.timeline || [])
            .filter((t) => t.step === 'cancelled')
            .pop()

          const isBasket = (mostRecentExchange.items && mostRecentExchange.items.length > 1) || mostRecentExchange.isBasket
          const combinedTitle = isBasket
            ? 'Combined Items'
            : (mostRecentExchange.donation?.title || 'Food Donation')

          latestCancelledDelivery = {
            _id: mostRecentExchange._id,
            orderNo: mostRecentExchange.orderNo || `FD-${mostRecentExchange._id.toString().slice(-8).toUpperCase()}`,
            donationTitle: combinedTitle,
            items: mostRecentExchange.items || [],
            isBasket,
            donorName: mostRecentExchange.donation?.donorOrganization || mostRecentExchange.donor?.fullName || 'Local Donor',
            cancellationReason:
              lastCancelledTimeline?.note ||
              lastCancelledTimeline?.title ||
              'Order was cancelled because the food reached its safe consumption limit or courier reported an issue.',
            cancelledAt: lastCancelledTimeline?.time || mostRecentExchange.updatedAt,
          }
        }
      } else if (mostRecentExchange.status === 'completed') {
        const sixHoursAgo = new Date(Date.now() - 6 * 60 * 60 * 1000)
        if (new Date(mostRecentExchange.updatedAt) >= sixHoursAgo) {
          const { isBasket, totalUnits: totalServings, title: combinedTitle, unit } =
            getExchangeQuantitySummary(mostRecentExchange)

          latestCompletedDelivery = {
            _id: mostRecentExchange._id,
            orderNo: mostRecentExchange.orderNo || `FD-${mostRecentExchange._id.toString().slice(-8).toUpperCase()}`,
            donationTitle: combinedTitle,
            servings: totalServings,
            unit,
            items: mostRecentExchange.items || [],
            isBasket,
            donorName: mostRecentExchange.donation?.donorOrganization || mostRecentExchange.donor?.fullName || 'Local Donor',
            completedAt: mostRecentExchange.updatedAt,
          }
        }
      }
    }
  }

  // Expiring soon listings (items expiring within 6 hours)
  const now = new Date()
  const in6Hours = new Date(now.getTime() + 6 * 60 * 60 * 1000)

  const expiringSoonRaw = await FoodDonation.find({
    status: 'available',
    $or: [
      { expiresAt: { $gt: now, $lte: in6Hours } },
      { bestBefore: { $gt: now, $lte: in6Hours } },
    ],
  })
    .populate('donor', 'fullName organizationName')
    .limit(4)
    .sort({ expiresAt: 1, bestBefore: 1 })

  const expiringSoon = expiringSoonRaw.map((d) => {
    const expTime = d.expiresAt || d.bestBefore
    const diffMs = expTime ? expTime.getTime() - now.getTime() : 2 * 60 * 60 * 1000
    const hours = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60)))
    const mins = Math.max(0, Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60)))

    return {
      _id: d._id,
      title: d.title,
      donor: d.donorOrganization || d.donor?.organizationName || d.donor?.fullName || d.donorName || 'Local Donor',
      servings: d.servings || d.quantity,
      unit: d.unit || 'servings',
      countdown: `${hours}h ${mins}m`,
      imageUrl: d.imageUrl,
      pickupWindow: d.pickupWindow,
      deliveryOptions: d.deliveryOptions || ['volunteer', 'direct'],
    }
  })

  // Receiver ALWAYS holds only their own Stage 2 / Direct-Pickup handover verification code
  // while active. Stage 1 volunteer pickup codes are never exposed to the receiver.
  const receiverVisibleCode = activeDelivery
    ? extractAuthorizedStageCode(activeDelivery, 'delivery')
    : null

  let formattedActiveDelivery = null
  if (activeDelivery) {
    let activeChanged = false
    const isPrePickup = [
      'accepted',
      'ready_for_pickup',
      'awaiting_donor_pickup',
      'searching_for_volunteer',
      'volunteer_assigned',
    ].includes(activeDelivery.status)

    let donorTrustPin = false
    if (activeDelivery.donor) {
      const dProf = await DonorProfile.findOne({ user: activeDelivery.donor._id || activeDelivery.donor }).lean()
      donorTrustPin = Boolean(dProf?.locationConfirmed)
      const dValid = validateLatLng(dProf?.lat, dProf?.lng)
      if (isPrePickup && dProf?.pickupAddress && dProf.pickupAddress.trim() !== (activeDelivery.pickupAddress || '').trim()) {
        activeDelivery.pickupAddress = dProf.pickupAddress.trim()
        if (dValid) {
          activeDelivery.pickupCoords = { lat: dValid.lat, lng: dValid.lng }
        } else {
          activeDelivery.pickupCoords = { lat: null, lng: null }
        }
        activeChanged = true
      }
    }

    const activePickupValid = validateLatLng(activeDelivery.pickupCoords?.lat, activeDelivery.pickupCoords?.lng)
    const donValid = validateLatLng(activeDelivery.donation?.lat, activeDelivery.donation?.lng)
    let finalPickupCoords = activePickupValid
      ? activeDelivery.pickupCoords
      : donValid
      ? { lat: donValid.lat, lng: donValid.lng }
      : null

    if (activeDelivery.pickupAddress) {
      const verifiedP = await ensureAccurateProfileCoords(
        activeDelivery.pickupAddress,
        finalPickupCoords?.lat,
        finalPickupCoords?.lng,
        { trustPinnedCoords: donorTrustPin }
      )
      if (verifiedP && (verifiedP.updated || !validateLatLng(finalPickupCoords?.lat, finalPickupCoords?.lng))) {
        finalPickupCoords = { lat: verifiedP.lat, lng: verifiedP.lng }
        activeDelivery.pickupCoords = finalPickupCoords
        activeChanged = true
      }
    }

    const realReceiverDropoff =
      (profile.dropoffAddress && !['87 Elm Street, Downtown, CA 90210', 'Receiver Address', 'Indore'].includes(profile.dropoffAddress.trim())
        ? profile.dropoffAddress.trim()
        : null) ||
      (profile.organizationAddress && !['87 Elm Street, Downtown, CA 90210', 'Receiver Address', 'Indore'].includes(profile.organizationAddress.trim())
        ? profile.organizationAddress.trim()
        : null)

    const profValidCoords = validateLatLng(profile.lat, profile.lng)
    let finalDropoffCoords = validateLatLng(activeDelivery.dropoffCoords?.lat, activeDelivery.dropoffCoords?.lng)
      ? activeDelivery.dropoffCoords
      : null
    if (realReceiverDropoff && realReceiverDropoff !== (activeDelivery.dropoffAddress || '').trim()) {
      activeDelivery.dropoffAddress = realReceiverDropoff
      if (profValidCoords) {
        finalDropoffCoords = { lat: profValidCoords.lat, lng: profValidCoords.lng }
        activeDelivery.dropoffCoords = finalDropoffCoords
      } else {
        finalDropoffCoords = null
        activeDelivery.dropoffCoords = { lat: null, lng: null }
      }
      activeChanged = true
    } else if (!finalDropoffCoords && profValidCoords) {
      finalDropoffCoords = { lat: profValidCoords.lat, lng: profValidCoords.lng }
      activeDelivery.dropoffCoords = finalDropoffCoords
      activeChanged = true
    }

    if (activeDelivery.dropoffAddress) {
      const verifiedD = await ensureAccurateProfileCoords(
        activeDelivery.dropoffAddress,
        finalDropoffCoords?.lat,
        finalDropoffCoords?.lng,
        { trustPinnedCoords: Boolean(profile.locationConfirmed) }
      )
      if (verifiedD && (verifiedD.updated || !validateLatLng(finalDropoffCoords?.lat, finalDropoffCoords?.lng))) {
        finalDropoffCoords = { lat: verifiedD.lat, lng: verifiedD.lng }
        activeDelivery.dropoffCoords = finalDropoffCoords
        activeChanged = true
      }
    }

    let finalVolunteerCoords = validateLatLng(activeDelivery.volunteerCoords?.lat, activeDelivery.volunteerCoords?.lng)
      ? activeDelivery.volunteerCoords
      : null
    let volunteerBaseCoords = null
    let volunteerBaseAddress = ''
    let courierTransport = activeDelivery.volunteerInfo?.transportType || ''

    if (activeDelivery.volunteer) {
      const volProf = await VolunteerProfile.findOne({ user: activeDelivery.volunteer._id || activeDelivery.volunteer }).lean()
      if (volProf) {
        courierTransport = volProf.transportType || courierTransport
        volunteerBaseAddress = volProf.operatingNeighborhood || ''
        const volValidCoords = validateLatLng(volProf.lat, volProf.lng)
        if (volunteerBaseAddress) {
          const verifiedVol = await ensureAccurateProfileCoords(volunteerBaseAddress, volProf.lat, volProf.lng, {
            trustPinnedCoords: Boolean(volProf.locationConfirmed),
          })
          if (verifiedVol) {
            volunteerBaseCoords = { lat: verifiedVol.lat, lng: verifiedVol.lng }
          }
        } else if (volValidCoords) {
          volunteerBaseCoords = { lat: volValidCoords.lat, lng: volValidCoords.lng }
        }
        if (volunteerBaseCoords && !finalVolunteerCoords) {
          finalVolunteerCoords = { ...volunteerBaseCoords, updatedAt: new Date() }
          activeDelivery.volunteerCoords = finalVolunteerCoords
          activeChanged = true
        }
      }
    }

    if (activeChanged) {
      await activeDelivery.save().catch(() => {})
    }

    const { isBasket, totalUnits: totalServings, title: combinedTitle, unit } =
      getExchangeQuantitySummary(activeDelivery)

    formattedActiveDelivery = {
      _id: activeDelivery._id,
      orderNo: activeDelivery.orderNo || `FD-${activeDelivery._id.toString().slice(-8).toUpperCase()}`,
      donorName:
        activeDelivery.donation?.donorOrganization ||
        activeDelivery.donor?.organizationName ||
        activeDelivery.donor?.fullName ||
        'Local Donor',
      donorPhone: activeDelivery.donor?.phone || activeDelivery.donation?.donorPhone || '',
      courierPhone: activeDelivery.volunteer?.phone || activeDelivery.courierPhone || activeDelivery.volunteerInfo?.phone || '',
      receiverOrg: profile.organizationName || req.user.fullName || 'Receiver Organization',
      deliveryType: activeDelivery.deliveryType || 'volunteer_delivery',
      isDirectPickup: activeDelivery.deliveryType === 'direct_pickup',
      deliveryCode: receiverVisibleCode,
      handoverCode: receiverVisibleCode,
      verificationStatus: {
        pickupVerified: Boolean(activeDelivery.verification?.pickup?.verified),
        deliveryVerified: Boolean(activeDelivery.verification?.delivery?.verified),
      },
      status: activeDelivery.status,
      volunteerStatus: activeDelivery.volunteerStatus,
      stage: activeDelivery.stage || (activeDelivery.status === 'in_transit' ? 4 : 3),
      courier: (activeDelivery.volunteer || activeDelivery.volunteerInfo?.name)
        ? {
            name: activeDelivery.volunteerInfo?.name || activeDelivery.volunteer?.fullName || 'Assigned Courier',
            transport: courierTransport || 'car',
            eta: activeDelivery.eta || '',
            rating: typeof activeDelivery.volunteerInfo?.rating === 'number' ? activeDelivery.volunteerInfo.rating : 0,
            phone: activeDelivery.volunteer?.phone || activeDelivery.courierPhone || activeDelivery.volunteerInfo?.phone || '',
            avatar: activeDelivery.volunteerInfo?.avatar || '',
          }
        : null,
      donationTitle: combinedTitle,
      servings: totalServings,
      unit: isBasket ? 'items' : unit,
      items: activeDelivery.items || [],
      isBasket,
      dropoffAddress: activeDelivery.dropoffAddress || profile.dropoffAddress,
      pickupAddress: activeDelivery.pickupAddress,
      pickupWindow: activeDelivery.pickupWindow || 'Flexible',
      pickupCoords: finalPickupCoords,
      dropoffCoords: finalDropoffCoords,
      volunteerCoords: finalVolunteerCoords,
      volunteerBaseCoords,
      volunteerBaseAddress,
    }
  }

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        orgName: profile.organizationName || req.user.fullName || 'Receiver Organization',
        receiverName: profile.contactPerson || req.user.fullName || 'Receiver',
        stats: {
          mealsReceived: mealsReceived || 0,
          activeDeliveries: activeDeliveries || 0,
          pendingRequests: pendingRequests || 0,
          volunteerAssistance: volunteerAssistance || 0,
          // Compatibility fallbacks
          mealsThisWeek: mealsReceived || 0,
          volunteersDeployed: volunteerAssistance || 0,
        },
        activeDelivery: formattedActiveDelivery,
        latestCancelledDelivery,
        latestCompletedDelivery,
        expiringSoon,
      },
      'Receiver dashboard retrieved successfully.'
    )
  )
})

// 2. GET /api/receiver/badges
export const getReceiverBadges = asyncHandler(async (req, res) => {
  const userId = req.user._id

  const [pendingRequests, activePickups, unreadNotifications] = await Promise.all([
    FoodRequest.countDocuments({ receiver: userId, status: 'pending' }),
    Exchange.countDocuments({
      receiver: userId,
      status: { $in: ['accepted', 'ready_for_pickup', 'volunteer_assigned', 'picked_up', 'in_transit'] },
    }),
    Notification.countDocuments({ user: userId, isRead: false }),
  ])

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        requests: pendingRequests,
        pickups: activePickups,
        notifications: unreadNotifications,
      },
      'Badges count fetched.'
    )
  )
})

// 3. GET /api/receiver/listings
export const getReceiverListings = asyncHandler(async (req, res) => {
  const { q, category, dietary, radius = '10', sort = 'distance', lat, lng } = req.query
  const userId = req.user._id

  // Determine user coordinates (from query first, then profile)
  let userLat = lat != null && lat !== '' && !isNaN(Number(lat)) ? Number(lat) : null
  let userLng = lng != null && lng !== '' && !isNaN(Number(lng)) ? Number(lng) : null

  if (userLat == null || userLng == null) {
    const profile = await ReceiverProfile.findOne({ user: userId })
    if (profile?.lat != null && profile?.lng != null && !isNaN(Number(profile.lat)) && !isNaN(Number(profile.lng))) {
      userLat = Number(profile.lat)
      userLng = Number(profile.lng)
    }
  }

  const filter = { status: 'available' }

  // Keyword live search
  if (q && q.trim()) {
    const regex = new RegExp(q.trim(), 'i')
    filter.$or = [
      { title: regex },
      { description: regex },
      { donorName: regex },
      { donorOrganization: regex },
      { pickupAddress: regex },
    ]
  }

  // Category filter
  if (category && category !== 'All') {
    if (category === 'Cooked Meals') {
      filter.category = { $in: ['Cooked Meal', 'Cooked Meals'] }
    } else if (category === 'Packaged Goods') {
      filter.category = { $in: ['Packaged & Canned', 'Packaged Goods'] }
    } else if (category === 'Beverages & Other') {
      filter.category = { $in: ['Beverages & Other', 'Beverages', 'Other'] }
    } else {
      filter.category = category
    }
  }

  // Dietary filters (if passed)
  if (dietary) {
    const dietaryList = Array.isArray(dietary)
      ? dietary
      : dietary.split(',').map((d) => d.trim()).filter(Boolean)
    if (dietaryList.length > 0) {
      filter.dietary = { $all: dietaryList }
    }
  }

  // Do not show fully expired listings
  const now = new Date()
  const expiryCondition = {
    $or: [
      { expiresAt: { $gt: now } },
      { bestBefore: { $gt: now } },
      { expiresAt: null, bestBefore: null },
    ],
  }

  if (filter.$or) {
    filter.$and = [{ $or: filter.$or }, expiryCondition]
    delete filter.$or
  } else {
    filter.$and = [expiryCondition]
  }

  const rawListings = await FoodDonation.find(filter).populate('donor', 'fullName organizationName city avatar phone')

  // Map & calculate distance in KM + live countdown
  const listingsWithDistance = await Promise.all(
    rawListings.map(async (doc) => {
      const docLat = doc.lat != null && !isNaN(Number(doc.lat)) ? Number(doc.lat) : null
      const docLng = doc.lng != null && !isNaN(Number(doc.lng)) ? Number(doc.lng) : null

      // Compute road distance in km (with automatic Haversine fallback)
      let distanceKm = null
      if (userLat != null && userLng != null && docLat != null && docLng != null) {
        distanceKm = await calculateRoadDistanceKm(userLat, userLng, docLat, docLng)
      } else {
        distanceKm = calculateDistanceKm(userLat, userLng, docLat, docLng)
      }
      const distanceFormatted = formatDistanceKm(distanceKm)

    const exp = doc.expiresAt || doc.bestBefore || new Date(Date.now() + 4 * 3600 * 1000)
    const diffMs = exp.getTime() - now.getTime()
    const isExpired = diffMs <= 0

    let countdown = 'Expired'
    if (!isExpired) {
      const days = Math.floor(diffMs / (1000 * 60 * 60 * 24))
      const hours = Math.floor((diffMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60))
      const mins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60))
      if (days > 0) {
        countdown = `${days}d ${hours}h`
      } else {
        countdown = `${hours}h ${mins}m`
      }
    }

    const donorOrgName = doc.donorOrganization || doc.donor?.organizationName || ''
    const donorDisplayName = donorOrgName || doc.donor?.fullName || doc.donorName || 'Local Donor'
    const donorIdStr = (doc.donor?._id || doc.donor)?.toString() || ''

    return {
      _id: doc._id,
      title: doc.title,
      category: doc.category,
      donor: donorDisplayName,
      donorId: donorIdStr,
      donorName: doc.donor?.fullName || doc.donorName || 'Local Donor',
      donorOrganization: donorOrgName,
      donorAvatar: doc.donor?.avatar || '',
      donorCity: doc.donor?.city || '',
      distance: distanceFormatted,
      distanceVal: distanceKm,
      servings: doc.servings != null ? doc.servings : doc.quantity,
      initialServings: doc.initialQuantity || doc.servings || doc.quantity,
      unit: doc.unit || 'servings',
      pickupWindow: doc.pickupWindow,
      deliveryTag: doc.deliveryOptions?.includes('volunteer')
        ? 'Volunteer Delivery Available'
        : 'Direct Pickup Only',
      deliveryType: doc.deliveryOptions?.includes('volunteer') ? 'volunteer' : 'direct',
      deliveryOptions: doc.deliveryOptions || ['volunteer', 'direct'],
      dietary: doc.dietary || [],
      imageUrl: doc.imageUrl || '',
      expiresAt: exp,
      diffMs,
      countdown,
      isExpired,
      description: doc.description,
      pickupAddress: doc.pickupAddress,
    }
  }))

  // Distance filter by radius (in km)
  let filtered = listingsWithDistance.filter((item) => !item.isExpired)

  // Apply radius filter if radius is specified and user coordinates are available
  if (radius && radius !== 'all' && !isNaN(Number(radius))) {
    const maxRadius = parseFloat(radius)
    if (userLat != null && userLng != null) {
      // Do not silently treat missing coordinates as being within the radius
      filtered = filtered.filter(
        (item) => item.distanceVal != null && item.distanceVal <= maxRadius
      )
    }
  }

  // Sorting
  if (sort === 'expiring') {
    filtered.sort((a, b) => a.diffMs - b.diffMs)
  } else {
    // Sort by distance (known distance ascending, unknown distance at the end)
    filtered.sort((a, b) => {
      if (a.distanceVal == null && b.distanceVal == null) return 0
      if (a.distanceVal == null) return 1
      if (b.distanceVal == null) return -1
      return a.distanceVal - b.distanceVal
    })
  }

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        listings: filtered,
        total: filtered.length,
        userLocationAvailable: userLat != null && userLng != null,
      },
      'Listings fetched.'
    )
  )
})

// 4. GET /api/receiver/listings/:id
export const getListingById = asyncHandler(async (req, res) => {
  const listing = await FoodDonation.findById(req.params.id)
  if (!listing) throw new ApiError(404, 'Listing not found.')

  return res.status(200).json(new ApiResponse(200, listing, 'Listing retrieved.'))
})

// 5. POST /api/receiver/requests
export const createFoodRequest = asyncHandler(async (req, res) => {
  const { listingId, servings, deliveryMethod, preferredDate, notes, items } = req.body
  const userId = req.user._id

  // Determine whether it's a multi-item basket or single item
  let requestItemsInput = []
  if (Array.isArray(items) && items.length > 0) {
    requestItemsInput = items
  } else if (listingId) {
    requestItemsInput = [{ listingId, servings: servings || 1 }]
  } else {
    throw new ApiError(400, 'Listing ID or items array is required.')
  }

  // Extract all listing IDs
  const listingIds = requestItemsInput
    .map((it) => it.listingId || it.donationId || it._id)
    .filter(Boolean)
  if (listingIds.length === 0) {
    throw new ApiError(400, 'At least one valid food item is required.')
  }

  const listings = await FoodDonation.find({ _id: { $in: listingIds } })
  if (listings.length !== listingIds.length) {
    throw new ApiError(404, 'One or more food listings were not found.')
  }

  // Fast map lookup
  const listingMap = new Map()
  listings.forEach((l) => listingMap.set(l._id.toString(), l))

  // Validate that all items belong to the same donor/community!
  const firstDonorId = listings[0].donor?.toString()
  for (const listing of listings) {
    if (listing.donor?.toString() !== firstDonorId) {
      throw new ApiError(400, 'All food items in a basket must belong to the same community/donor.')
    }
  }

  const now = new Date()
  const validatedItems = []
  let totalRequestedUnits = 0

  for (const inputItem of requestItemsInput) {
    const lId = (inputItem.listingId || inputItem.donationId || inputItem._id)?.toString()
    const listing = listingMap.get(lId)
    if (!listing) continue

    const isPastExpiry =
      (listing.bestBefore && listing.bestBefore <= now) ||
      (listing.expiresAt && listing.expiresAt <= now)

    if (listing.status !== 'available' || isPastExpiry) {
      if (isPastExpiry && listing.status === 'available') {
        listing.status = 'expired'
        await listing.save()
      }
      throw new ApiError(400, `"${listing.title}" is no longer available or has expired.`)
    }

    const requestedQty = Number(inputItem.servings || inputItem.quantity) || 1
    const availableQty = Number(listing.servings != null ? listing.servings : (listing.quantity != null ? listing.quantity : 0))
    if (availableQty <= 0) {
      throw new ApiError(400, `"${listing.title}" is no longer available or already fully claimed.`)
    }
    if (requestedQty > availableQty) {
      throw new ApiError(
        400,
        `Requested quantity (${requestedQty}) for "${listing.title}" exceeds available amount (${availableQty}).`
      )
    }

    totalRequestedUnits += requestedQty
    validatedItems.push({
      donation: listing._id,
      title: listing.title,
      requestedQuantity: requestedQty,
      requestedUnit: listing.unit || 'Servings',
      category: listing.category || 'Cooked Meals',
      imageUrl: listing.imageUrl || '',
    })
  }

  if (validatedItems.length === 0) {
    throw new ApiError(400, 'No valid available food items in request.')
  }

  const primaryListing = listings[0]
  const isBasket = validatedItems.length > 1

  const profile = await ReceiverProfile.findOne({ user: userId })

  // Authoritative completed exchanges count for this receiver
  const completedCount = await Exchange.countDocuments({
    receiver: userId,
    status: { $in: ['completed', 'delivered'] },
  })

  const selectedDeliveryPreference =
    deliveryMethod === 'direct_pickup' ||
    deliveryMethod === 'Direct Receiver Pickup' ||
    deliveryMethod === 'Self-Pickup'
      ? 'direct_pickup'
      : 'volunteer_delivery'

  const requestSummaryMessage = isBasket
    ? (notes ? `${notes} (Basket: ${validatedItems.length} items, ${totalRequestedUnits} total units)` : `Combined basket request for ${validatedItems.length} items (${totalRequestedUnits} total units)`)
    : (notes || `Request for ${validatedItems[0].requestedQuantity} ${validatedItems[0].requestedUnit}`)

  const newRequest = await FoodRequest.create({
    donation: primaryListing._id,
    items: validatedItems,
    isBasket,
    donor: primaryListing.donor,
    receiver: userId,
    receiverName: profile?.contactPerson || req.user.fullName,
    receiverOrganization: profile?.organizationName || req.user.fullName || 'Receiver Organization',
    receiverPhone: profile?.phone || req.user.phone,
    receiverExchangesCount: completedCount,
    message: requestSummaryMessage,
    requestedQuantity: isBasket ? totalRequestedUnits : validatedItems[0].requestedQuantity,
    requestedUnit: isBasket ? 'items' : validatedItems[0].requestedUnit,
    deliveryPreference: selectedDeliveryPreference,
    deliveryMethod: selectedDeliveryPreference,
    status: 'pending',
    preferredDate: preferredDate || new Date().toISOString().slice(0, 10),
    notes: notes || '',
  })

  // Check notification preferences and create in-app notification for receiver
  if (profile?.notificationPrefs?.requestStatusUpdates !== false) {
    await safeCreateNotification({
      user: userId,
      title: 'Request Submitted',
      message: isBasket
        ? `Your combined request for ${validatedItems.length} items has been submitted for review.`
        : `Your request for ${validatedItems[0].requestedQuantity} ${validatedItems[0].requestedUnit || 'Servings'} of ${primaryListing.title} has been submitted for review.`,
      type: 'request',
      link: '/receiver/requests',
    })
  }

  // Notify the actual owner/donor of the listing (respects donor's newFoodRequest preference)
  await createDonorNotification(primaryListing.donor, {
    title: 'New Food Request',
    message: isBasket
      ? `${req.user.fullName || profile?.organizationName || 'A receiver'} requested a combined basket of ${validatedItems.length} items (${totalRequestedUnits} total units).`
      : `${req.user.fullName || profile?.organizationName || 'A receiver'} requested ${validatedItems[0].requestedQuantity} ${primaryListing.unit || 'servings'} of "${primaryListing.title}".`,
    category: 'newFoodRequest',
    type: 'request',
    link: '/donor/requests',
    relatedId: newRequest._id,
  })

  return res.status(201).json(
    new ApiResponse(201, newRequest, 'Food request submitted successfully.')
  )
})

// 6. GET /api/receiver/requests
export const getReceiverRequests = asyncHandler(async (req, res) => {
  const { status } = req.query
  const userId = req.user._id

  const filter = { receiver: userId }
  if (status && status !== 'all') {
    if (status === 'completed' || status === 'approved') {
      filter.status = { $in: ['completed', 'delivered', 'approved', 'accepted'] }
    } else {
      filter.status = status
    }
  }

  const requests = await FoodRequest.find(filter)
    .populate('donation')
    .populate('items.donation')
    .populate('donor', 'fullName organizationName')
    .sort({ createdAt: -1 })

  const allReqs = await FoodRequest.find({ receiver: userId })
  const counts = {
    all: allReqs.length,
    pending: allReqs.filter((r) => r.status === 'pending').length,
    completed: allReqs.filter((r) => ['completed', 'delivered', 'approved', 'accepted'].includes(r.status)).length,
    declined: allReqs.filter((r) => r.status === 'declined').length,
  }

  const formatted = requests.map((r) => {
    const isCompletedStatus = ['completed', 'delivered', 'approved', 'accepted'].includes(r.status)
    const isBasket = (r.items && r.items.length > 1) || r.isBasket
    const itemsList = r.items && r.items.length > 0 ? r.items : (r.donation ? [{
      donation: r.donation._id,
      title: r.donation.title,
      requestedQuantity: r.requestedQuantity,
      requestedUnit: r.requestedUnit,
      category: r.donation.category,
      imageUrl: r.donation.imageUrl,
    }] : [])

    const combinedTitle = isBasket
      ? 'Combined Items'
      : (r.donation?.title || 'Food Donation')
    const totalServings = isBasket
      ? itemsList.reduce((s, it) => s + (Number(it.requestedQuantity) || 1), 0)
      : (r.requestedQuantity || 1)

    return {
      _id: r._id,
      title: combinedTitle,
      donor: r.donation?.donorOrganization || r.donor?.organizationName || r.donor?.fullName || 'Local Donor',
      servings: totalServings,
      unit: isBasket ? 'items' : (r.requestedUnit || 'servings'),
      date: r.preferredDate || r.createdAt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
      method: r.deliveryPreference === 'direct_pickup' ? 'Self-Pickup' : 'Volunteer Courier',
      category: isBasket ? 'Multiple Categories' : (r.donation?.category || 'Cooked Meals'),
      status: isCompletedStatus ? 'completed' : r.status,
      imageUrl: itemsList[0]?.imageUrl || r.donation?.imageUrl || '',
      items: itemsList,
      isBasket,
    }
  })

  // Sort with most recent at top and older ones at bottom
  formatted.sort((a, b) => {
    const timeB = new Date(b.updatedAt || b.createdAt || 0).getTime()
    const timeA = new Date(a.updatedAt || a.createdAt || 0).getTime()
    return timeB - timeA
  })

  return res.status(200).json(
    new ApiResponse(200, { requests: formatted, counts }, 'Requests fetched.')
  )
})

// 7. PATCH /api/receiver/requests/:id/cancel
export const cancelFoodRequest = asyncHandler(async (req, res) => {
  const request = await FoodRequest.findOne({ _id: req.params.id, receiver: req.user._id })
  if (!request) throw new ApiError(404, 'Request not found.')
  if (request.status !== 'pending') {
    throw new ApiError(400, 'Only pending requests can be cancelled.')
  }

  request.status = 'cancelled'
  await request.save()

  return res.status(200).json(new ApiResponse(200, request, 'Request cancelled.'))
})

// 8. GET /api/receiver/pickups
export const getReceiverPickups = asyncHandler(async (req, res) => {
  const { tab = 'in_progress' } = req.query
  const userId = req.user._id

  // Auto-cancel any expired donations or active runs where food expired
  await autoCancelExpiredDonationsAndExchanges()

  const inProgressStatuses = [
    'accepted',
    'ready_for_pickup',
    'awaiting_donor_pickup',
    'searching_for_volunteer',
    'volunteer_assigned',
    'picked_up_by_volunteer',
    'picked_up',
    'out_for_delivery',
    'awaiting_receiver_delivery',
    'in_transit',
  ]

  let statusFilter
  if (tab === 'completed') {
    statusFilter = { $in: ['completed', 'delivered'] }
  } else if (tab === 'cancelled') {
    statusFilter = 'cancelled'
  } else {
    statusFilter = { $in: inProgressStatuses }
  }

  const exchanges = await Exchange.find({
    receiver: userId,
    status: statusFilter,
  })
    .select('+verification.delivery.codeEncrypted +pickupCode +deliveryCode')
    .populate('donation')
    .populate('items.donation')
    .populate('request', 'requestedQuantity requestedUnit')
    .populate('donor', 'fullName city phone organizationName')
    .populate('volunteer')
    .sort({ updatedAt: -1 })

  const volunteerIds = exchanges
    .filter((e) => e.volunteer)
    .map((e) => e.volunteer._id || e.volunteer)
  const donorIds = exchanges
    .filter((e) => e.donor)
    .map((e) => e.donor._id || e.donor)
  const [volProfiles, donorProfiles, recProfile] = await Promise.all([
    volunteerIds.length > 0 ? VolunteerProfile.find({ user: { $in: volunteerIds } }).lean() : Promise.resolve([]),
    donorIds.length > 0 ? DonorProfile.find({ user: { $in: donorIds } }).lean() : Promise.resolve([]),
    ReceiverProfile.findOne({ user: userId }).lean(),
  ])
  const volProfileMap = new Map(volProfiles.map((p) => [p.user.toString(), p]))
  const donorProfileMap = new Map(donorProfiles.map((p) => [p.user.toString(), p]))

  const [inProgressCount, completedCount, cancelledCount] = await Promise.all([
    Exchange.countDocuments({
      receiver: userId,
      status: { $in: inProgressStatuses },
    }),
    Exchange.countDocuments({
      receiver: userId,
      status: { $in: ['completed', 'delivered'] },
    }),
    Exchange.countDocuments({
      receiver: userId,
      status: 'cancelled',
    }),
  ])

  const formatted = await Promise.all(
    exchanges.map(async (ex) => {
      const isDirect = ex.deliveryType === 'direct_pickup'
      const isVolunteerCourier = ex.deliveryType === 'volunteer_delivery'

      let changed = false
      const isPrePickupActive = [
        'accepted',
        'ready_for_pickup',
        'awaiting_donor_pickup',
        'searching_for_volunteer',
        'volunteer_assigned',
      ].includes(ex.status)
      const isAnyActive = !['completed', 'delivered', 'cancelled'].includes(ex.status)

      const dKey = ex.donor ? (ex.donor._id || ex.donor).toString() : null
      const dProf = dKey ? donorProfileMap.get(dKey) : null
      const donorTrustPin = Boolean(dProf?.locationConfirmed)
      const receiverTrustPin = Boolean(recProfile?.locationConfirmed)

      const dValidCoords = validateLatLng(dProf?.lat, dProf?.lng)
      if (isPrePickupActive && dProf?.pickupAddress && dProf.pickupAddress.trim() !== (ex.pickupAddress || '').trim()) {
        ex.pickupAddress = dProf.pickupAddress.trim()
        if (dValidCoords) {
          ex.pickupCoords = { lat: dValidCoords.lat, lng: dValidCoords.lng }
        } else {
          ex.pickupCoords = { lat: null, lng: null }
        }
        changed = true
      }

      const exPickupValid = validateLatLng(ex.pickupCoords?.lat, ex.pickupCoords?.lng)
      const exDonValid = validateLatLng(ex.donation?.lat, ex.donation?.lng)
      let finalPickupCoords = exPickupValid
        ? ex.pickupCoords
        : exDonValid
        ? { lat: exDonValid.lat, lng: exDonValid.lng }
        : null
      let finalDropoffCoords = validateLatLng(ex.dropoffCoords?.lat, ex.dropoffCoords?.lng)
        ? ex.dropoffCoords
        : null

      if (isAnyActive && recProfile) {
        const realReceiverAddr =
          (recProfile.dropoffAddress && !['87 Elm Street, Downtown, CA 90210', 'Receiver Address', 'Indore'].includes(recProfile.dropoffAddress.trim())
            ? recProfile.dropoffAddress.trim()
            : null) ||
          (recProfile.organizationAddress && !['87 Elm Street, Downtown, CA 90210', 'Receiver Address', 'Indore'].includes(recProfile.organizationAddress.trim())
            ? recProfile.organizationAddress.trim()
            : null)

        const recValidCoords = validateLatLng(recProfile.lat, recProfile.lng)
        if (realReceiverAddr && realReceiverAddr !== (ex.dropoffAddress || '').trim()) {
          ex.dropoffAddress = realReceiverAddr
          if (recValidCoords) {
            finalDropoffCoords = { lat: recValidCoords.lat, lng: recValidCoords.lng }
            ex.dropoffCoords = finalDropoffCoords
          } else {
            finalDropoffCoords = null
            ex.dropoffCoords = { lat: null, lng: null }
          }
          changed = true
        } else if (!finalDropoffCoords && recValidCoords) {
          finalDropoffCoords = { lat: recValidCoords.lat, lng: recValidCoords.lng }
          ex.dropoffCoords = finalDropoffCoords
          changed = true
        }
      }

      if (ex.pickupAddress && (isAnyActive || !finalPickupCoords)) {
        const verifiedP = await ensureAccurateProfileCoords(ex.pickupAddress, finalPickupCoords?.lat, finalPickupCoords?.lng, {
          trustPinnedCoords: donorTrustPin,
        })
        if (verifiedP && (verifiedP.updated || !finalPickupCoords)) {
          finalPickupCoords = { lat: verifiedP.lat, lng: verifiedP.lng }
          ex.pickupCoords = finalPickupCoords
          changed = true
        }
      }

      if (ex.dropoffAddress && (isAnyActive || !finalDropoffCoords)) {
        const verifiedD = await ensureAccurateProfileCoords(ex.dropoffAddress, finalDropoffCoords?.lat, finalDropoffCoords?.lng, {
          trustPinnedCoords: receiverTrustPin,
        })
        if (verifiedD && (verifiedD.updated || !finalDropoffCoords)) {
          finalDropoffCoords = { lat: verifiedD.lat, lng: verifiedD.lng }
          ex.dropoffCoords = finalDropoffCoords
          changed = true
        }
      }

      let finalVolunteerCoords = validateLatLng(ex.volunteerCoords?.lat, ex.volunteerCoords?.lng)
        ? ex.volunteerCoords
        : null
      let volunteerBaseCoords = null
      let volunteerBaseAddress = ''
      let courierTransport = ex.volunteerInfo?.transportType || ''

      if (ex.volunteer) {
        const volKey = (ex.volunteer._id || ex.volunteer).toString()
        const volProf = volProfileMap.get(volKey)
        if (volProf) {
          courierTransport = volProf.transportType || courierTransport
          volunteerBaseAddress = volProf.operatingNeighborhood || ''
          const volValidCoords = validateLatLng(volProf.lat, volProf.lng)
          if (volunteerBaseAddress) {
            const verifiedVol = await ensureAccurateProfileCoords(
              volunteerBaseAddress,
              volProf.lat,
              volProf.lng,
              { trustPinnedCoords: Boolean(volProf.locationConfirmed) }
            )
            if (verifiedVol) {
              volunteerBaseCoords = { lat: verifiedVol.lat, lng: verifiedVol.lng }
              if (verifiedVol.updated) {
                VolunteerProfile.updateOne(
                  { _id: volProf._id },
                  { $set: { lat: verifiedVol.lat, lng: verifiedVol.lng } }
                ).catch(() => {})
              }
            }
          } else if (volValidCoords) {
            volunteerBaseCoords = { lat: volValidCoords.lat, lng: volValidCoords.lng }
          }

          if (volunteerBaseCoords) {
            const curVolLat = finalVolunteerCoords?.lat
            const curVolLng = finalVolunteerCoords?.lng
            const missingVol = !validateLatLng(curVolLat, curVolLng)
            const isStaleNearSector4 =
              !volProf.locationConfirmed &&
              ex.status === 'volunteer_assigned' &&
              !missingVol &&
              calculateDistanceKm(curVolLat, curVolLng, 21.1923, 81.3585) <= 0.8 &&
              calculateDistanceKm(volunteerBaseCoords.lat, volunteerBaseCoords.lng, 21.1923, 81.3585) > 0.8

            if (missingVol || isStaleNearSector4) {
              finalVolunteerCoords = { ...volunteerBaseCoords, updatedAt: new Date() }
              ex.volunteerCoords = finalVolunteerCoords
              changed = true
            }
          }
        }
      }

      if (changed) {
        await ex.save().catch(() => {})
      }

    // Extract last cancellation note if cancelled
    const lastCancelledTimeline = ex.status === 'cancelled'
      ? (ex.timeline || []).filter((t) => t.step === 'cancelled').pop()
      : null

    // Receiver sees ONLY their own handover verification code while active:
    // - Direct pickup: Receiver shares this code with the Donor at pickup.
    // - Volunteer delivery: Receiver shares this Stage 2 code ONLY with the Volunteer upon delivery.
    const codeForReceiver = ['completed', 'delivered', 'cancelled'].includes(ex.status)
      ? null
      : extractAuthorizedStageCode(ex, 'delivery')

    const { isBasket, totalUnits: basketTotalUnits, unit: resolvedUnit, title: combinedTitle } =
      getExchangeQuantitySummary(ex)

    return {
      _id: ex._id,
      orderNo: ex.orderNo || `FD-${ex._id.toString().slice(-8).toUpperCase()}`,
      title: combinedTitle,
      servings: basketTotalUnits,
      unit: isBasket ? 'items' : resolvedUnit,
      items: ex.items || [],
      isBasket,
      donor: ex.donation?.donorOrganization || ex.donor?.organizationName || ex.donor?.fullName || 'Local Donor',
      donorPhone: ex.donor?.phone || ex.donation?.donorPhone || '',
      courierPhone: ex.volunteer?.phone || ex.courierPhone || ex.volunteerInfo?.phone || '',
      deliveryType: ex.deliveryType,
      isDirectPickup: isDirect,
      isVolunteerCourier,
      courier: (ex.volunteer || ex.volunteerInfo?.name)
        ? {
            name: ex.volunteerInfo?.name || ex.volunteer?.fullName || 'Assigned Courier',
            transport: courierTransport || 'car',
            eta: ex.eta || '',
            rating: typeof ex.volunteerInfo?.rating === 'number' ? ex.volunteerInfo.rating : 0,
            deliveriesCompleted: ex.volunteerInfo?.deliveriesCompleted || 0,
            phone: ex.volunteer?.phone || ex.courierPhone || ex.volunteerInfo?.phone || '',
            avatar: ex.volunteerInfo?.avatar || '',
          }
        : null,
      volunteerStatus: ex.volunteerStatus,
      pickupAddress: ex.pickupAddress || 'Donor Address',
      dropoffAddress: ex.dropoffAddress || '',
      pickupCoords: finalPickupCoords,
      dropoffCoords: finalDropoffCoords,
      volunteerCoords: finalVolunteerCoords,
      volunteerBaseCoords,
      volunteerBaseAddress,
      pickupWindow: ex.pickupWindow || 'Standard Window',
      handoverCode: codeForReceiver,
      deliveryCode: codeForReceiver,
      verificationStatus: {
        pickupVerified: Boolean(ex.verification?.pickup?.verified),
        deliveryVerified: Boolean(ex.verification?.delivery?.verified),
        deliveryLockedUntil: ex.verification?.delivery?.lockedUntil || null,
      },
      stage: ex.stage || (ex.status === 'in_transit' ? 4 : ex.status === 'completed' ? 5 : 3),
      status: ex.status,
      cancellationReason:
        lastCancelledTimeline?.note ||
        lastCancelledTimeline?.title ||
        'Order was cancelled for food safety or courier issue.',
      cancelledAt: lastCancelledTimeline?.time || ex.updatedAt,
      imageUrl: ex.donation?.imageUrl || '',
      feedback: ex.feedback,
      donorFeedback: ex.receiverToDonorFeedback,
      volunteerFeedback: ex.receiverToVolunteerFeedback || ex.receiverFeedback,
      donorReviewStatus: ex.receiverToDonorFeedback?.rating ? 'submitted' : 'pending',
      volunteerReviewStatus: (ex.receiverToVolunteerFeedback?.rating || ex.receiverFeedback?.rating) ? 'submitted' : 'pending',
      deliveredAt: ex.deliveredAt,
    }
  }))

  // Sort with most recent at top and older ones at bottom
  formatted.sort((a, b) => {
    const timeB = new Date(b.deliveredAt || b.cancelledAt || b.updatedAt || b.createdAt || 0).getTime()
    const timeA = new Date(a.deliveredAt || a.cancelledAt || a.updatedAt || a.createdAt || 0).getTime()
    return timeB - timeA
  })

  return res.status(200).json(
    new ApiResponse(
      200,
      { pickups: formatted, counts: { in_progress: inProgressCount, completed: completedCount, cancelled: cancelledCount } },
      'Pickups fetched.'
    )
  )
})

// 8b. POST /api/receiver/orders/:id/verify-pickup — blocked bypass; Donor verifies Receiver code
export const verifyDirectPickup = asyncHandler(async (req, res) => {
  const order = await Exchange.findOne({ _id: req.params.id, receiver: req.user._id })
  if (!order) throw new ApiError(404, 'Order not found.')

  if (order.deliveryType !== 'direct_pickup') {
    throw new ApiError(400, 'This order is not a direct pickup.')
  }

  if (order.status === 'completed' && order.handoverConfirmed) {
    return res
      .status(200)
      .json(new ApiResponse(200, { order: sanitizeExchangeCodes(order.toObject()) }, 'Pickup has already been verified and completed.'))
  }

  throw new ApiError(
    400,
    'Please show your verification code on this card to the Donor so the Donor can verify and complete the handover.'
  )
})

// 9. PATCH /api/receiver/orders/:id/received — requires prior cryptographic verification
export const markOrderReceived = asyncHandler(async (req, res) => {
  const order = await Exchange.findOne({ _id: req.params.id, receiver: req.user._id }).populate('donation')
  if (!order) throw new ApiError(404, 'Order not found.')

  const isVerified = Boolean(order.handoverConfirmed) || Boolean(order.verification?.delivery?.verified)
  if (!isVerified && order.status !== 'completed') {
    throw new ApiError(
      400,
      order.deliveryType === 'direct_pickup'
        ? 'Direct pickup must be verified by the Donor using your verification code.'
        : 'Delivery must be verified by the Volunteer using your delivery verification code.'
    )
  }

  return res.status(200).json(
    new ApiResponse(200, sanitizeExchangeCodes(order.toObject()), 'Order handover already verified and completed.')
  )
})

// 10. POST /api/receiver/orders/:id/rating
export const rateOrder = asyncHandler(async (req, res) => {
  const { target = 'donor', rating, comment } = req.body
  const order = await Exchange.findOne({ _id: req.params.id, receiver: req.user._id })
  if (!order) throw new ApiError(404, 'Order not found.')

  if (order.status !== 'completed' && order.status !== 'delivered') {
    throw new ApiError(400, 'Feedback can only be submitted for completed exchanges.')
  }

  const numRating = Number(rating)
  if (!numRating || numRating < 1 || numRating > 5) {
    throw new ApiError(400, 'Rating must be between 1 and 5.')
  }

  const feedbackData = {
    rating: numRating,
    comment: (comment || '').trim(),
    submittedAt: new Date(),
    submittedBy: req.user._id,
  }

  if (target === 'volunteer') {
    if (order.deliveryType !== 'volunteer_delivery' || !order.volunteer) {
      throw new ApiError(400, 'This exchange did not involve volunteer assistance.')
    }
    // Prevent duplicate volunteer review
    if (order.receiverToVolunteerFeedback?.rating || order.receiverFeedback?.rating) {
      throw new ApiError(400, 'You have already submitted a review for the volunteer of this exchange.')
    }

    order.receiverToVolunteerFeedback = feedbackData
    order.receiverFeedback = feedbackData
    order.feedback = {
      ...feedbackData,
      role: 'receiver',
    }
    await order.save()

    // Immediately synchronize volunteer's rating & review statistics
    await syncVolunteerRating(order.volunteer).catch((err) => {
      console.error('Failed to sync volunteer rating:', err.message)
    })

    // Notify volunteer about rating
    await safeCreateNotification({
      user: order.volunteer,
      title: 'New Receiver Rating Received',
      message: `Receiver left a ${feedbackData.rating}★ rating for your delivery run.`,
      type: 'impact',
      link: '/volunteer/dashboard',
      relatedId: order._id,
    })

    return res.status(200).json(
      new ApiResponse(200, { target: 'volunteer', feedback: feedbackData }, 'Volunteer rating submitted successfully.')
    )
  } else {
    // Target is 'donor'
    // Prevent duplicate donor review
    if (order.receiverToDonorFeedback?.rating) {
      throw new ApiError(400, 'You have already submitted a review for the donor of this exchange.')
    }

    order.receiverToDonorFeedback = feedbackData
    if (order.deliveryType === 'direct_pickup' && !order.feedback?.rating) {
      order.feedback = {
        ...feedbackData,
        role: 'receiver',
      }
    }
    await order.save()

    return res.status(200).json(
      new ApiResponse(200, { target: 'donor', feedback: feedbackData }, 'Donor rating submitted successfully.')
    )
  }
})

// 11. POST /api/receiver/orders/:id/issue
export const reportOrderIssue = asyncHandler(async (req, res) => {
  const { issueType, description, photoUrl } = req.body
  const order = await Exchange.findOne({ _id: req.params.id, receiver: req.user._id })
  if (!order) throw new ApiError(404, 'Order not found.')

  if (!description || !description.trim()) {
    throw new ApiError(400, 'Please provide a description of the issue.')
  }

  const issue = await OrderIssue.create({
    order: order._id,
    receiver: req.user._id,
    issueType: issueType || 'other',
    description: description.trim(),
    photoUrl: photoUrl || '',
    status: 'open',
  })

  await safeCreateNotification({
    user: req.user._id,
    title: 'Issue Reported',
    message: `Your issue regarding Order #${order.orderNo || order._id} has been logged. Our support team is investigating.`,
    type: 'system',
    link: '/receiver/pickups',
  })

  return res.status(201).json(new ApiResponse(201, issue, 'Issue reported successfully.'))
})

// 12. PATCH /api/receiver/orders/:id/status (courier/donor advancement endpoint)
export const updateOrderStatus = asyncHandler(async (req, res) => {
  const { stage, status } = req.body
  const order = await Exchange.findById(req.params.id)
  if (!order) throw new ApiError(404, 'Order not found.')

  const isParticipant =
    req.user.role === 'admin' ||
    (order.donor && order.donor.equals(req.user._id)) ||
    (order.receiver && order.receiver.equals(req.user._id)) ||
    (order.volunteer && order.volunteer.equals(req.user._id))

  if (!isParticipant) {
    throw new ApiError(403, 'You are not authorized to update this order.')
  }

  if (
    ['picked_up', 'picked_up_by_volunteer', 'completed', 'delivered'].includes(status) ||
    Number(stage) >= 5
  ) {
    throw new ApiError(
      400,
      'Handover and completion transitions require code verification through the verification endpoints.'
    )
  }

  if (stage && Number(stage) < 5) order.stage = Number(stage)
  if (status) order.status = status

  order.timeline.push({
    step: status || `stage_${stage}`,
    title: `Order advanced to stage ${stage || status}`,
    time: new Date(),
    actor: req.user.role ? req.user.role.charAt(0).toUpperCase() + req.user.role.slice(1) : 'System',
    note: `Order status updated to ${status || 'stage ' + stage}`,
  })

  await order.save()
  return res.status(200).json(new ApiResponse(200, sanitizeExchangeCodes(order.toObject()), 'Order status updated.'))
})

// 13. GET /api/receiver/history
export const getReceiverHistory = asyncHandler(async (req, res) => {
  const { q, sort = 'desc', page = 1, limit = 20 } = req.query
  const userId = req.user._id

  const filter = {
    receiver: userId,
    status: { $in: ['completed', 'delivered'] },
  }

  const completedOrders = await Exchange.find(filter)
    .populate('donation')
    .populate('items.donation')
    .populate('request', 'requestedQuantity requestedUnit')
    .populate('donor', 'fullName organizationName')
    .sort({ updatedAt: sort === 'asc' ? 1 : -1 })

  let formatted = completedOrders.map((ex) => {
    const { isBasket, totalUnits: totalQty, unit, title: combinedTitle } =
      getExchangeQuantitySummary(ex)

    return {
      _id: ex._id,
      orderNo: ex.orderNo || `FD-${ex._id.toString().slice(-8).toUpperCase()}`,
      foodItem: combinedTitle,
      donor: ex.donation?.donorOrganization || ex.donor?.fullName || 'Local Donor',
      qty: `${totalQty} ${isBasket ? 'Items' : unit}`,
      date: ex.deliveredAt
        ? new Date(ex.deliveredAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
        : new Date(ex.updatedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
      rawDate: ex.deliveredAt || ex.updatedAt,
      method: ex.deliveryType === 'volunteer_delivery' ? 'Volunteer' : 'Self-Pickup',
      status: 'Completed',
      category: isBasket ? 'Multiple Categories' : (ex.donation?.category || 'Cooked Meals'),
      items: ex.items || [],
      isBasket,
    }
  })

  if (q && q.trim()) {
    const term = q.trim().toLowerCase()
    formatted = formatted.filter(
      (item) =>
        item.foodItem.toLowerCase().includes(term) ||
        item.donor.toLowerCase().includes(term) ||
        item.orderNo.toLowerCase().includes(term)
    )
  }

  // Sort with most recent at top and older ones at bottom
  formatted.sort((a, b) => {
    const timeB = new Date(b.deliveredAt || b.rawDate || b.date || 0).getTime()
    const timeA = new Date(a.deliveredAt || a.rawDate || a.date || 0).getTime()
    return sort === 'asc' ? timeA - timeB : timeB - timeA
  })

  return res.status(200).json(
    new ApiResponse(200, { history: formatted, total: formatted.length }, 'History fetched.')
  )
})

// 14. GET /api/receiver/history/stats
export const getReceiverHistoryStats = asyncHandler(async (req, res) => {
  const userId = req.user._id

  const completed = await Exchange.find({
    receiver: userId,
    status: { $in: ['completed', 'delivered'] },
  }).populate('donation').populate('request', 'requestedQuantity requestedUnit')

  // 1. Total Meals Claimed (servings/portions claimed by the receiver)
  let totalMealsClaimed = 0
  const donorsSet = new Set()
  let volunteerAssisted = 0

  const categoryCounts = {
    'Cooked Meals': 0,
    'Fresh Produce': 0,
    Bakery: 0,
    'Packaged Goods': 0,
  }
  let totalCategoryItems = 0

  completed.forEach((ex) => {
    const { totalUnits: qty } = getExchangeQuantitySummary(ex)
    totalMealsClaimed += qty

    // Donor tracking
    const donorKey = ex.donor?.toString() || ex.donation?.donorOrganization || ex.donation?.donor?.toString()
    if (donorKey) donorsSet.add(donorKey)

    // Volunteer-assisted tracking
    if (ex.deliveryType === 'volunteer_delivery' || ex.volunteer != null) {
      volunteerAssisted++
    }

    // Category tracking (by completed food item/exchange to avoid mixing physical units)
    const cat = ex.donation?.category
    totalCategoryItems++
    if (cat === 'Cooked Meal' || cat === 'Cooked Meals') categoryCounts['Cooked Meals']++
    else if (cat === 'Fresh Produce') categoryCounts['Fresh Produce']++
    else if (cat === 'Bakery') categoryCounts['Bakery']++
    else categoryCounts['Packaged Goods']++
  })

  // 2. Total Collections (count of successfully completed food collections: self-pickup + volunteer)
  const totalCollections = completed.length

  // 3. Donors Connected (count of unique donors)
  const donorsConnected = donorsSet.size

  // 5. Category Breakdown: dynamically calculated percentage of food items received by category
  const breakdown = {
    cookedMeals: totalCategoryItems > 0 ? Math.round((categoryCounts['Cooked Meals'] / totalCategoryItems) * 100) : 0,
    freshProduce: totalCategoryItems > 0 ? Math.round((categoryCounts['Fresh Produce'] / totalCategoryItems) * 100) : 0,
    bakery: totalCategoryItems > 0 ? Math.round((categoryCounts['Bakery'] / totalCategoryItems) * 100) : 0,
    packagedGoods: totalCategoryItems > 0 ? Math.round((categoryCounts['Packaged Goods'] / totalCategoryItems) * 100) : 0,
  }

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        totalMealsClaimed,
        totalCollections,
        donorsConnected,
        volunteerAssisted,
        breakdown,
        // Compatibility fallbacks
        donorsSupported: donorsConnected,
        foodRescuedKg: Math.round(totalMealsClaimed * 0.4),
      },
      'History stats computed.'
    )
  )
})

// 15. GET /api/receiver/orders/:id/receipt
export const getOrderReceipt = asyncHandler(async (req, res) => {
  const order = await Exchange.findOne({ _id: req.params.id, receiver: req.user._id })
    .populate('donation')
    .populate('items.donation')
    .populate('request', 'requestedQuantity requestedUnit')
    .populate('donor', 'fullName city')

  if (!order) throw new ApiError(404, 'Order not found.')

  const profile = await ReceiverProfile.findOne({ user: req.user._id })

  const { isBasket, totalUnits: totalQty, unit, title: combinedTitle } =
    getExchangeQuantitySummary(order)

  const receiptData = {
    orderNo: order.orderNo || `FD-${order._id.toString().slice(-8).toUpperCase()}`,
    foodItem: combinedTitle,
    donor: order.donation?.donorOrganization || order.donor?.fullName || 'Local Community Partner',
    donorAddress: order.donation?.pickupAddress || 'San Francisco, CA',
    receiverOrg: profile?.organizationName || req.user.fullName || 'Receiver Organization',
    receiverTaxId: profile?.taxId || '84-2948102',
    receiverAddress: profile?.dropoffAddress || req.user.city || '87 Elm Street, Downtown, CA 90210',
    quantity: `${totalQty} ${isBasket ? 'Items' : unit}`,
    date: order.deliveredAt
      ? new Date(order.deliveredAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
      : new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
    deliveryMethod: order.deliveryType === 'volunteer_delivery' ? 'Volunteer Courier' : 'Self-Pickup',
    taxExemptNote:
      'This non-profit food donation receipt confirms the transfer of surplus edible food directly to a verified 501(c)(3) charitable organization under the Bill Emerson Good Samaritan Food Donation Act.',
  }

  return res.status(200).json(new ApiResponse(200, receiptData, 'Receipt details fetched.'))
})

// 16. GET /api/receiver/profile
export const getReceiverProfile = asyncHandler(async (req, res) => {
  const userId = req.user._id
  let profile = await ReceiverProfile.findOne({ user: userId })
  if (!profile) {
    profile = await ReceiverProfile.create({
      user: userId,
      organizationName: req.user.fullName ? `${req.user.fullName}'s Organization` : 'Receiver Organization',
      contactPerson: req.user.fullName || 'Receiver Contact',
      organizationAddress: req.user.city || '',
      storageCapacity: 'Refrigerated & Dry',
      operatingHours: '08:00 - 18:00',
      phone: req.user.phone || '',
      email: req.user.email || '',
      website: '',
      dropoffAddress: req.user.city || '',
    })
  }

  const user = await User.findById(userId).select('-passwordHash')

  return res.status(200).json(
    new ApiResponse(200, { profile, user: user.toSafeObject ? user.toSafeObject() : user }, 'Profile retrieved.')
  )
})

// 17. PUT /api/receiver/profile
export const updateReceiverProfile = asyncHandler(async (req, res) => {
  const { organizationName, contactPerson, phone, email, website, dropoffAddress, about, lat, lng, pinConfirmed } = req.body
  const userId = req.user._id

  if (!organizationName || !contactPerson || !email) {
    throw new ApiError(400, 'Organization name, contact person, and email are required.')
  }

  // Basic email validation
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  if (!emailRegex.test(email)) {
    throw new ApiError(400, 'Please provide a valid email address.')
  }

  const existingProfile = await ReceiverProfile.findOne({ user: userId }).lean()
  const resolved = await resolveProfileLocationUpdate({
    existingAddress: existingProfile?.dropoffAddress || existingProfile?.organizationAddress || '',
    existingLat: existingProfile?.lat ?? null,
    existingLng: existingProfile?.lng ?? null,
    existingConfirmed: Boolean(existingProfile?.locationConfirmed),
    newAddress: dropoffAddress,
    lat,
    lng,
    pinConfirmed: Boolean(pinConfirmed),
    requireCoordsOnAddressChange: true,
  })
  if (resolved.error) {
    throw new ApiError(400, resolved.error)
  }

  const cleanDropoff = resolved.address
  const verifiedLat = resolved.lat
  const verifiedLng = resolved.lng

  const profile = await ReceiverProfile.findOneAndUpdate(
    { user: userId },
    {
      organizationName: organizationName.trim(),
      contactPerson: contactPerson.trim(),
      phone: phone ? phone.trim() : req.user.phone || '',
      email: email.trim().toLowerCase(),
      dropoffAddress: cleanDropoff,
      organizationAddress: cleanDropoff,
      ...(about !== undefined && { about: (about || '').trim() }),
      ...(website !== undefined && { website: (website || '').trim() }),
      ...(verifiedLat != null && verifiedLng != null && {
        lat: verifiedLat,
        lng: verifiedLng,
        locationConfirmed: Boolean(resolved.locationConfirmed),
      }),
    },
    { new: true, upsert: true }
  )

  await User.findByIdAndUpdate(userId, {
    fullName: contactPerson.trim(),
    phone: phone ? phone.trim() : req.user.phone,
    email: email.trim().toLowerCase(),
  })

  // Synchronize any active deliveries so donor & volunteer tracking immediately reflects the new address & coordinates
  if (cleanDropoff || (verifiedLat != null && verifiedLng != null)) {
    const updateObj = {}
    if (cleanDropoff) updateObj.dropoffAddress = cleanDropoff
    if (verifiedLat != null && verifiedLng != null) {
      updateObj.dropoffCoords = { lat: verifiedLat, lng: verifiedLng }
    }
    await Exchange.updateMany(
      {
        receiver: userId,
        status: {
          $in: [
            'accepted',
            'ready_for_pickup',
            'searching_for_volunteer',
            'volunteer_assigned',
            'picked_up_by_volunteer',
            'picked_up',
            'out_for_delivery',
            'in_transit',
          ],
        },
      },
      { $set: updateObj }
    )
  }

  return res.status(200).json(new ApiResponse(200, profile, 'Profile updated successfully.'))
})

// 18. PUT /api/receiver/profile/capacity
export const updateReceiverCapacity = asyncHandler(async (req, res) => {
  const {
    storageTypes,
    maxServingsPerPickup,
    peopleServedPerDay,
    preferredPickupWindows,
    vehicleAvailable,
    dietaryPrefs,
    preferredCategories,
  } = req.body

  const profile = await ReceiverProfile.findOneAndUpdate(
    { user: req.user._id },
    {
      capacity: {
        storageTypes: storageTypes || ['refrigerated', 'dry'],
        maxServingsPerPickup: Number(maxServingsPerPickup) || 100,
        peopleServedPerDay: Number(peopleServedPerDay) || 150,
        preferredPickupWindows: preferredPickupWindows || ['Morning (09:00 - 12:00)'],
        vehicleAvailable: Boolean(vehicleAvailable),
      },
      ...(dietaryPrefs && { dietaryPrefs }),
      ...(preferredCategories && { preferredCategories }),
    },
    { new: true, upsert: true }
  )

  return res.status(200).json(new ApiResponse(200, profile, 'Capacity preferences saved.'))
})

// 19. PUT /api/receiver/profile/notifications
export const updateReceiverNotificationPrefs = asyncHandler(async (req, res) => {
  const {
    newFoodAvailable,
    requestStatusUpdates,
    deliveryAlerts,
    urgentExpiryAlerts,
    weeklyImpactDigest,
    smsNotifications,
  } = req.body

  const profile = await ReceiverProfile.findOneAndUpdate(
    { user: req.user._id },
    {
      notificationPrefs: {
        newFoodAvailable: Boolean(newFoodAvailable),
        requestStatusUpdates: Boolean(requestStatusUpdates),
        deliveryAlerts: Boolean(deliveryAlerts),
        urgentExpiryAlerts: Boolean(urgentExpiryAlerts),
        weeklyImpactDigest: Boolean(weeklyImpactDigest),
        smsNotifications: Boolean(smsNotifications),
      },
    },
    { new: true, upsert: true }
  )

  return res.status(200).json(
    new ApiResponse(200, profile.notificationPrefs, 'Notification preferences saved.')
  )
})

// 20. GET /api/receiver/notifications
export const getReceiverNotifications = asyncHandler(async (req, res) => {
  const notifications = await Notification.find({ user: req.user._id })
    .sort({ createdAt: -1 })
    .limit(30)

  return res.status(200).json(new ApiResponse(200, notifications, 'Notifications fetched.'))
})

// 21. PATCH /api/receiver/notifications/:id/read
export const markNotificationAsRead = asyncHandler(async (req, res) => {
  const notif = await Notification.findOneAndUpdate(
    { _id: req.params.id, user: req.user._id },
    { isRead: true },
    { new: true }
  )
  return res.status(200).json(new ApiResponse(200, notif, 'Notification marked as read.'))
})

// 22. PATCH /api/receiver/notifications/read-all
export const markAllNotificationsAsRead = asyncHandler(async (req, res) => {
  await Notification.updateMany({ user: req.user._id, isRead: false }, { isRead: true })
  return res.status(200).json(new ApiResponse(200, null, 'All notifications marked as read.'))
})
