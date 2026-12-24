import { useState, useEffect } from 'react'
import { useNavigate, Link, useOutletContext } from 'react-router-dom'
import {
  Utensils,
  Truck,
  Users,
  CheckCircle2,
  Clock,
  Phone,
  AlertCircle,
  AlertTriangle,
  KeyRound,
  MapPin,
  Copy,
  Check,
  X,
} from 'lucide-react'
import receiverService from '../../services/receiverService'
import { OrderDetailsModal } from '../../components/receiver/ReceiverModals'
import { getFoodImageUrl, handleImageError } from '../../utils/imageHelper'
import PhoneContactModal from '../../components/common/PhoneContactModal'
import { getFoodHeading, getCombinedFoodTitle, getOrderItems } from '../../utils/unitHelper'
import CombinedItemsBreakdown from '../../components/common/CombinedItemsBreakdown'
import LiveTrackingMap from '../../components/common/LiveTrackingMap'

export default function ReceiverDashboard() {
  const navigate = useNavigate()
  const { refreshBadges } = useOutletContext() || {}

  const [loading, setLoading] = useState(true)
  const [dashboardData, setDashboardData] = useState(null)
  const [completedDeliveries, setCompletedDeliveries] = useState([])
  const [deliveryViewTab, setDeliveryViewTab] = useState('active')
  const [error, setError] = useState('')

  // Modals state
  const [selectedOrder, setSelectedOrder] = useState(null)
  const [detailsModalOpen, setDetailsModalOpen] = useState(false)
  const [confirmingReceipt, setConfirmingReceipt] = useState(false)
  const [copiedCode, setCopiedCode] = useState(false)
  const [toastMessage, setToastMessage] = useState('')
  const [dismissedCancelled, setDismissedCancelled] = useState(false)
  const [dismissedCompleted, setDismissedCompleted] = useState(false)
  const [phoneModal, setPhoneModal] = useState(null)

  const loadDashboard = async () => {
    try {
      setLoading(true)
      const [res, compRes] = await Promise.allSettled([
        receiverService.getDashboard(),
        receiverService.getPickups('completed'),
      ])
      if (res.status === 'fulfilled' && res.value?.data) {
        setDashboardData(res.value.data)
      }
      if (compRes.status === 'fulfilled' && compRes.value?.data?.pickups) {
        const sorted = [...compRes.value.data.pickups].sort((a, b) => {
          const timeB = new Date(b.deliveredAt || b.cancelledAt || b.updatedAt || b.createdAt || 0).getTime()
          const timeA = new Date(a.deliveredAt || a.cancelledAt || a.updatedAt || a.createdAt || 0).getTime()
          return timeB - timeA
        })
        setCompletedDeliveries(sorted)
      }
    } catch (err) {
      setError('Unable to load dashboard data.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadDashboard()
  }, [])

  const handleConfirmReceived = async (orderId) => {
    try {
      setConfirmingReceipt(true)
      await receiverService.markOrderReceived(orderId)
      setToastMessage('Order confirmed as delivered and received! Added to History.')
      setTimeout(() => setToastMessage(''), 4500)
      if (refreshBadges) refreshBadges()
      await loadDashboard()
    } catch (err) {
      alert(err.message || 'Failed to confirm delivery.')
    } finally {
      setConfirmingReceipt(false)
    }
  }

  // Determine dynamic greeting
  const getGreeting = () => {
    const hours = new Date().getHours()
    if (hours < 12) return 'Good Morning'
    if (hours < 17) return 'Good Afternoon'
    return 'Good Evening'
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-8 bg-gray-200 rounded-md w-64 animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-white rounded-2xl border border-gray-200 animate-pulse" />
          ))}
        </div>
        <div className="h-72 bg-white rounded-2xl border border-gray-200 animate-pulse" />
      </div>
    )
  }

  const stats = {
    mealsReceived: dashboardData?.stats?.mealsReceived ?? dashboardData?.stats?.mealsThisWeek ?? 0,
    activeDeliveries: dashboardData?.stats?.activeDeliveries ?? 0,
    pendingRequests: dashboardData?.stats?.pendingRequests ?? 0,
    volunteerAssistance: dashboardData?.stats?.volunteerAssistance ?? dashboardData?.stats?.volunteersDeployed ?? 0,
  }

  const activeDelivery = dashboardData?.activeDelivery
  const latestCancelledDelivery = dashboardData?.latestCancelledDelivery
  const latestCompletedDelivery = dashboardData?.latestCompletedDelivery

  return (
    <div className="space-y-6">
      {/* Toast */}
      {toastMessage && (
        <div className="fixed top-20 right-6 z-50 flex items-center gap-2 px-4 py-3 bg-[#2E7D32] text-white rounded-xl shadow-xl text-xs font-semibold animate-in slide-in-from-top-4">
          <CheckCircle2 className="w-4 h-4" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* 1. 4 Top Stat Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Meals Received */}
        <div className="bg-white rounded-2xl p-5 border border-[#E5E7EB] shadow-xs flex items-center justify-between">
          <div>
            <span className="text-2xl sm:text-3xl font-extrabold text-[#2E7D32]">
              {stats.mealsReceived}
            </span>
            <p className="text-xs font-bold text-gray-800 mt-1">Meals Received</p>
            <p className="text-[11px] text-gray-400 font-medium">servings</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-[#2E7D32] flex items-center justify-center shrink-0">
            <Utensils className="w-5 h-5" />
          </div>
        </div>

        {/* Card 2: Active Deliveries */}
        <div className="bg-white rounded-2xl p-5 border border-[#E5E7EB] shadow-xs flex items-center justify-between">
          <div>
            <span className="text-2xl sm:text-3xl font-extrabold text-[#1565C0]">
              {stats.activeDeliveries}
            </span>
            <p className="text-xs font-bold text-gray-800 mt-1">Active Deliveries</p>
            <p className="text-[11px] text-gray-400 font-medium">ongoing</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#1565C0] flex items-center justify-center shrink-0">
            <Truck className="w-5 h-5" />
          </div>
        </div>

        {/* Card 3: Pending Requests */}
        <div className="bg-white rounded-2xl p-5 border border-[#E5E7EB] shadow-xs flex items-center justify-between">
          <div>
            <span className="text-2xl sm:text-3xl font-extrabold text-[#E65100]">
              {stats.pendingRequests}
            </span>
            <p className="text-xs font-bold text-gray-800 mt-1">Pending Requests</p>
            <p className="text-[11px] text-gray-400 font-medium">awaiting approval</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-orange-50 text-[#E65100] flex items-center justify-center shrink-0">
            <Clock className="w-5 h-5" />
          </div>
        </div>

        {/* Card 4: Volunteer Assistance */}
        <div className="bg-white rounded-2xl p-5 border border-[#E5E7EB] shadow-xs flex items-center justify-between">
          <div>
            <span className="text-2xl sm:text-3xl font-extrabold text-[#6A1B9A]">
              {stats.volunteerAssistance}
            </span>
            <p className="text-xs font-bold text-gray-800 mt-1">Volunteer Assistance</p>
            <p className="text-[11px] text-gray-400 font-medium">active couriers</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-purple-50 text-[#6A1B9A] flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Delivery / Exchange View Tabs (Active vs Completed) */}
      <div className="flex items-center gap-2 border-b border-gray-100 pb-2">
        <button
          onClick={() => setDeliveryViewTab('active')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            deliveryViewTab === 'active'
              ? 'bg-[#2E7D32] text-white shadow-xs'
              : 'bg-white text-gray-600 hover:bg-gray-100 border border-gray-200'
          }`}
        >
          <Truck className="w-4 h-4" />
          <span>Active Deliveries</span>
          <span
            className={`text-[10px] px-2 py-0.5 rounded-full ${
              deliveryViewTab === 'active' ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-600'
            }`}
          >
            {stats.activeDeliveries}
          </span>
        </button>

        <button
          onClick={() => setDeliveryViewTab('completed')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            deliveryViewTab === 'completed'
              ? 'bg-[#2E7D32] text-white shadow-xs'
              : 'bg-white text-gray-600 hover:bg-gray-100 border border-gray-200'
          }`}
        >
          <CheckCircle2 className="w-4 h-4" />
          <span>Completed</span>
          <span
            className={`text-[10px] px-2 py-0.5 rounded-full ${
              deliveryViewTab === 'completed'
                ? 'bg-white/20 text-white'
                : 'bg-emerald-50 text-emerald-800'
            }`}
          >
            {completedDeliveries.length || (latestCompletedDelivery ? 1 : 0)}
          </span>
        </button>
      </div>

      {deliveryViewTab === 'completed' ? (
        /* Completed Deliveries View */
        <div className="space-y-4">
          {completedDeliveries.length === 0 && !latestCompletedDelivery ? (
            <div className="bg-white rounded-3xl border border-gray-100 shadow-xs p-10 text-center space-y-3">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-50 text-[#2E7D32] flex items-center justify-center">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <h3 className="text-base font-bold text-gray-800">No Completed Deliveries Yet</h3>
              <p className="text-xs text-gray-500 max-w-sm mx-auto">
                Completed food donations and exchanges will appear here with the completed status tag.
              </p>
              <div className="pt-2">
                <Link
                  to="/receiver/browse"
                  className="px-5 py-2.5 rounded-xl bg-[#2E7D32] hover:bg-[#256828] text-white text-xs font-bold shadow-xs transition-colors cursor-pointer inline-flex items-center gap-1.5"
                >
                  <span>Browse Available Food</span>
                </Link>
              </div>
            </div>
          ) : (
            <div className="space-y-3.5">
              {(completedDeliveries.length > 0 ? completedDeliveries : [latestCompletedDelivery]).map((item) => (
                <div
                  key={item._id || item.orderNo}
                  className="bg-white rounded-2xl p-4 sm:p-5 border border-[#E5E7EB] shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:shadow-md transition-shadow"
                >
                  <div className="flex items-center gap-4 min-w-0">
                    <img
                      src={getFoodImageUrl(item.imageUrl, item.category)}
                      alt={item.title || item.donationTitle}
                      className="w-16 h-16 sm:w-18 sm:h-18 rounded-xl object-cover border border-gray-100 shrink-0"
                      onError={(e) => handleImageError(e, item.category)}
                    />
                    <div className="min-w-0 space-y-1">
                      <h4 className="text-sm sm:text-base font-bold text-gray-900 truncate">
                        {getFoodHeading(item, 'with_servings_suffix')}
                      </h4>
                      <CombinedItemsBreakdown items={getOrderItems(item)} />
                      <p className="text-xs font-semibold text-gray-600">
                        {item.donor || item.donorName}
                      </p>
                      <p className="text-[11px] text-gray-400">
                        Order #{item.orderNo || (item._id ? item._id.slice(-6).toUpperCase() : 'FD-001')} · Received safely
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 self-end sm:self-center shrink-0">
                    <span className="px-3 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-[#2E7D32] border border-emerald-200 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Completed
                    </span>
                    <Link
                      to="/receiver/pickups"
                      className="px-3.5 py-1.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 text-xs font-semibold transition-colors flex items-center gap-1"
                    >
                      <span>View History</span>
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        /* 2. Active Delivery Tracking */
        <div className="w-full bg-white rounded-2xl p-5 sm:p-6 border border-[#E5E7EB] shadow-xs flex flex-col justify-between">
          {activeDelivery ? (
            <div className="space-y-5">
              {/* Header info */}
              <div className="flex items-center justify-between flex-wrap gap-2 pb-3 border-b border-gray-100">
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-gray-900">
                    {activeDelivery.isDirectPickup
                      ? 'Active Pickup Tracking (Direct Self-Pickup)'
                      : 'Active Delivery Tracking (Volunteer Courier)'}
                  </h3>
                  <p className="text-xs text-gray-500 font-medium mt-0.5">
                    Order #{activeDelivery.orderNo} · {activeDelivery.donorName} →{' '}
                    {activeDelivery.receiverOrg}
                  </p>
                  <div className="mt-1">
                    <p className="text-sm font-bold text-gray-900">
                      {getFoodHeading(activeDelivery, 'with_servings_suffix')}
                    </p>
                    <CombinedItemsBreakdown items={getOrderItems(activeDelivery)} />
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-orange-50 text-[#E65100] border border-orange-200">
                    {activeDelivery.isDirectPickup ? 'Self-Pickup' : 'Volunteer Courier'}
                  </span>
                  <span className="px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-[#2E7D32]">
                    {activeDelivery.status || 'In Transit'}
                  </span>
                </div>
              </div>

              {/* Progress Stepper */}
              <div className="py-2">
                {activeDelivery.isDirectPickup ? (
                  <Stepper
                    steps={[
                      { label: 'Order Placed', stepNumber: 1 },
                      { label: 'Ready for Collection', stepNumber: 2 },
                      { label: 'Handover Verified', stepNumber: 3 },
                      { label: 'Delivered', stepNumber: 4 },
                    ]}
                    currentStep={
                      activeDelivery.status === 'completed'
                        ? 4
                        : activeDelivery.status === 'picked_up'
                        ? 3
                        : activeDelivery.status === 'ready_for_pickup'
                        ? 2
                        : 1
                    }
                  />
                ) : (
                  <Stepper currentStep={activeDelivery.stage || 4} />
                )}
              </div>

              {/* Specific Section: Direct Pickup Box vs Courier Row */}
              {activeDelivery.isDirectPickup ? (
                <div className="p-4 rounded-xl bg-[#E8F5E9]/50 border border-emerald-200/80 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <p className="text-xs font-bold text-gray-900 flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-[#2E7D32] shrink-0" />
                        <span>{activeDelivery.pickupAddress}</span>
                      </p>
                      <p className="text-[11px] text-gray-600 flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                        <span>Pickup Window: {activeDelivery.pickupWindow}</span>
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {activeDelivery.donorPhone && (
                        <button
                          type="button"
                          onClick={() => {
                            setPhoneModal({
                              isOpen: true,
                              title: 'Call Donor',
                              name: activeDelivery.donorName || 'Donor Partner',
                              phone: activeDelivery.donorPhone,
                              role: 'Food Donor',
                            })
                          }}
                          className="px-3 py-2 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 shadow-2xs"
                          title="Call or copy donor phone number"
                        >
                          <Phone className="w-3.5 h-3.5 text-[#2E7D32]" />
                          <span>Call Donor</span>
                        </button>
                      )}
                      <button
                        onClick={() => {
                          setSelectedOrder(activeDelivery)
                          setDetailsModalOpen(true)
                        }}
                        className="px-3 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-semibold transition-colors cursor-pointer"
                      >
                        Details
                      </button>
                    </div>
                  </div>

                  {activeDelivery.status !== 'completed' && (activeDelivery.deliveryCode || activeDelivery.handoverCode) ? (
                    <div className="p-3.5 rounded-xl bg-white border-2 border-dashed border-[#2E7D32]/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">
                          Your Pickup Verification Code
                        </p>
                        <p className="text-xl sm:text-2xl font-extrabold text-[#2E7D32] tracking-[0.2em] font-mono">
                          #{activeDelivery.deliveryCode || activeDelivery.handoverCode}
                        </p>
                        <p className="text-[11px] text-gray-500">
                          Show this code to the donor at pickup so they can verify handover.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(activeDelivery.deliveryCode || activeDelivery.handoverCode)
                          setCopiedCode(true)
                          setTimeout(() => setCopiedCode(false), 2000)
                        }}
                        className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer shrink-0"
                      >
                        {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedCode ? 'Copied!' : 'Copy Code'}</span>
                      </button>
                    </div>
                  ) : activeDelivery.status === 'completed' ? (
                    <div className="px-3 py-2 rounded-xl bg-white border border-emerald-300 text-xs font-bold text-[#2E7D32]">
                      Pickup Verified by Donor ✓
                    </div>
                  ) : null}
                </div>
              ) : (
                /* Courier Row */
                <div className="space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-gray-50 border border-gray-100">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-emerald-100 text-[#2E7D32] flex items-center justify-center font-bold text-xs shrink-0 overflow-hidden">
                        {activeDelivery.courier?.avatar ? (
                          <img
                            src={activeDelivery.courier.avatar}
                            alt={activeDelivery.courier.name}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          activeDelivery.courier?.name ? activeDelivery.courier.name.slice(0, 2).toUpperCase() : <Truck className="w-5 h-5 text-emerald-600" />
                        )}
                      </div>
                      <div>
                        <p className="text-xs sm:text-sm font-bold text-gray-900">
                          {activeDelivery.courier?.name || 'Searching for Volunteer Courier...'}
                        </p>
                        <p className="text-[11px] text-gray-500 mt-0.5 capitalize">
                          {activeDelivery.courier
                            ? `${(activeDelivery.courier.transport || 'Courier').replace(/_/g, ' ')}${activeDelivery.courier.eta ? ` · ETA ${activeDelivery.courier.eta}` : ''}${activeDelivery.courier.rating ? ` · ★ ${activeDelivery.courier.rating}` : ''}`
                            : 'Dispatching community volunteer courier...'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const courierPhone =
                            activeDelivery.courier?.phone ||
                            activeDelivery.courierPhone ||
                            ''
                          if (!courierPhone) return
                          const courierName =
                            activeDelivery.courier?.name ||
                            'Volunteer Courier'
                          setPhoneModal({
                            isOpen: true,
                            title: 'Call Courier',
                            name: courierName,
                            phone: courierPhone,
                            role: 'Volunteer Courier',
                          })
                        }}
                        disabled={!(activeDelivery.courier?.phone || activeDelivery.courierPhone)}
                        className="flex-1 sm:flex-none px-3.5 py-1.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 disabled:opacity-50 text-xs font-semibold text-gray-700 hover:text-emerald-800 transition-colors flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer"
                        title="Call or copy courier phone number"
                      >
                        <Phone className="w-3.5 h-3.5 text-[#2E7D32]" />
                        <span>Call Courier</span>
                      </button>

                      <button
                        onClick={() => {
                          setSelectedOrder(activeDelivery)
                          setDetailsModalOpen(true)
                        }}
                        className="flex-1 sm:flex-none px-3.5 py-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-semibold transition-colors cursor-pointer"
                      >
                        View Details
                      </button>
                    </div>
                  </div>

                  {/* Delivery Verification Code Box (Receiver shares ONLY with Volunteer upon food arrival) */}
                  {!['completed', 'delivered', 'cancelled'].includes(activeDelivery.status) &&
                    (activeDelivery.deliveryCode || activeDelivery.handoverCode) && (
                      <div className="p-3.5 rounded-xl border-2 border-dashed border-[#2E7D32]/50 bg-[#E8F5E9]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider">
                              Delivery Verification Code
                            </p>
                            <span className="text-[10px] font-semibold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">
                              {['picked_up_by_volunteer', 'picked_up', 'out_for_delivery', 'awaiting_receiver_delivery', 'in_transit'].includes(activeDelivery.status) ||
                              activeDelivery.verificationStatus?.pickupVerified
                                ? 'Food Picked Up'
                                : 'Awaiting Pickup'}
                            </span>
                          </div>
                          <p className="text-xl sm:text-2xl font-extrabold text-[#2E7D32] tracking-[0.2em] font-mono">
                            #{activeDelivery.deliveryCode || activeDelivery.handoverCode}
                          </p>
                          <p className="text-[11px] text-gray-500">
                            Share this code <strong>ONLY with the Volunteer</strong> when your food arrives.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(activeDelivery.deliveryCode || activeDelivery.handoverCode)
                            setCopiedCode(true)
                            setTimeout(() => setCopiedCode(false), 2000)
                          }}
                          className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-emerald-200 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 cursor-pointer shrink-0"
                        >
                          {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{copiedCode ? 'Copied!' : 'Copy Code'}</span>
                        </button>
                      </div>
                    )}
                </div>
              )}

              {/* Live Route Tracking Map (Donor -> Receiver) */}
              <div className="pt-1">
                <LiveTrackingMap
                  pickupCoords={activeDelivery.pickupCoords}
                  dropoffCoords={activeDelivery.dropoffCoords}
                  volunteerCoords={activeDelivery.volunteerCoords}
                  volunteerBaseCoords={activeDelivery.volunteerBaseCoords}
                  volunteerBaseAddress={activeDelivery.volunteerBaseAddress || ''}
                  pickupAddress={activeDelivery.pickupAddress || 'Donor Pickup Location'}
                  dropoffAddress={activeDelivery.dropoffAddress || 'Receiver Delivery Address'}
                  volunteerName={activeDelivery.courier?.name || 'Volunteer Courier'}
                  volunteerTransport={activeDelivery.courier?.transport || 'car'}
                  deliveryType={activeDelivery.deliveryType}
                  status={activeDelivery.status}
                  height="320px"
                  showExternalNav={true}
                  userRole="receiver"
                />
              </div>
            </div>
          ) : latestCancelledDelivery && !dismissedCancelled ? (
            <div className="p-4 sm:p-5 rounded-2xl bg-red-50/70 border border-red-200 space-y-3 relative">
              <button
                type="button"
                onClick={() => setDismissedCancelled(true)}
                className="absolute top-3.5 right-3.5 p-1 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-red-100 transition-colors cursor-pointer"
                title="Dismiss"
              >
                <X className="w-4 h-4" />
              </button>
              <div className="flex items-center justify-between flex-wrap gap-2 pb-3 border-b border-red-100 pr-8">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-red-100 text-red-600 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm sm:text-base font-bold text-gray-900">
                      Order Cancelled · {latestCancelledDelivery.donationTitle}
                    </h4>
                    <p className="text-xs text-gray-500 font-medium mt-0.5">
                      Order #{latestCancelledDelivery.orderNo} · {latestCancelledDelivery.donorName}
                    </p>
                  </div>
                </div>
                <span className="px-3 py-1 rounded-full text-xs font-bold bg-red-100 text-red-800 border border-red-200">
                  Order Cancelled
                </span>
              </div>
              <div className="p-3.5 rounded-xl bg-white border border-red-100 text-xs text-red-800 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="font-semibold text-gray-900">{latestCancelledDelivery.cancellationReason}</p>
                  <p className="text-[11px] text-gray-500">
                    Food safety policy prevents delivering expired or spoiled food. Please browse fresh available donations below.
                  </p>
                </div>
              </div>
              <div className="flex justify-end pt-1">
                <Link
                  to="/receiver/browse"
                  className="px-4 py-2 rounded-xl bg-[#2E7D32] hover:bg-[#256428] text-white text-xs font-bold transition-all shadow-xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <span>Browse Fresh Food</span>
                </Link>
              </div>
            </div>
          ) : latestCompletedDelivery && !dismissedCompleted ? (
            <div className="p-4 sm:p-5 rounded-2xl bg-emerald-50/70 border border-emerald-200 space-y-3 relative">
              <button
                type="button"
                onClick={() => setDismissedCompleted(true)}
                className="absolute top-3.5 right-3.5 p-1 rounded-lg text-emerald-600 hover:text-emerald-800 hover:bg-emerald-100 transition-colors cursor-pointer"
                title="Dismiss"
              >
                <X className="w-4 h-4" />
              </button>
              <div className="flex items-center justify-between flex-wrap gap-2 pb-3 border-b border-emerald-100 pr-8">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-emerald-100 text-[#2E7D32] flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm sm:text-base font-bold text-gray-900">
                      Delivery Completed! · {latestCompletedDelivery.donationTitle}
                    </h4>
                    <p className="text-xs text-gray-500 font-medium mt-0.5">
                      Order #{latestCompletedDelivery.orderNo} · {latestCompletedDelivery.donorName}
                    </p>
                  </div>
                </div>
                <span className="px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-[#2E7D32] border border-emerald-200 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Completed
                </span>
              </div>
              <div className="flex items-center justify-between flex-wrap gap-3 pt-1">
                <p className="text-xs text-emerald-800 font-medium">
                  Food received safely. Thank you for connecting with community donors!
                </p>
                <div className="flex items-center gap-2">
                  <Link
                    to="/receiver/pickups"
                    className="px-3.5 py-1.5 rounded-xl border border-gray-200 bg-white text-gray-700 text-xs font-semibold hover:bg-gray-50 transition-all cursor-pointer"
                  >
                    View History
                  </Link>
                  <Link
                    to="/receiver/browse"
                    className="px-4 py-1.5 rounded-xl bg-[#2E7D32] hover:bg-[#256428] text-white text-xs font-bold transition-all shadow-xs inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>Browse Fresh Food</span>
                  </Link>
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-white rounded-3xl border border-gray-100 shadow-xs p-10 text-center space-y-4">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-50 text-[#2E7D32] flex items-center justify-center">
                <Truck className="w-7 h-7" />
              </div>
              <div>
                <h3 className="text-base font-bold text-gray-800">No Active Pickups or Deliveries Right Now</h3>
                <p className="text-xs text-gray-500 mt-1 max-w-sm mx-auto">
                  Approved direct pickups and volunteer deliveries will appear here with live tracking.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <Link
                  to="/receiver/browse"
                  className="px-5 py-2.5 rounded-xl bg-[#2E7D32] hover:bg-[#256828] text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
                >
                  Browse Available Food
                </Link>
                <Link
                  to="/receiver/pickups"
                  className="px-5 py-2.5 rounded-xl border border-gray-200 text-gray-700 hover:bg-gray-50 text-xs font-semibold transition-colors cursor-pointer"
                >
                  View Order History
                </Link>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Order Details Modal */}
      <OrderDetailsModal
        order={selectedOrder}
        isOpen={detailsModalOpen}
        onClose={() => setDetailsModalOpen(false)}
        onCallCourier={(courier) => {
          setDetailsModalOpen(false)
          setPhoneModal({
            isOpen: true,
            title: 'Call Courier',
            name: courier?.name || 'Volunteer Courier',
            phone: courier?.phone || selectedOrder?.courierPhone || '+91 98200 44321',
            role: 'Volunteer Courier',
          })
        }}
      />

      {/* Phone Contact Modal (Call Courier / Dial Pad / Copy Phone Option) */}
      <PhoneContactModal
        isOpen={Boolean(phoneModal)}
        onClose={() => setPhoneModal(null)}
        title={phoneModal?.title}
        name={phoneModal?.name}
        phone={phoneModal?.phone}
        role={phoneModal?.role}
      />
    </div>
  )
}

// Dynamic Stepper Component
function Stepper({ steps, currentStep = 4 }) {
  const activeSteps = steps || [
    { label: 'Order Placed', stepNumber: 1 },
    { label: 'Preparing Food', stepNumber: 2 },
    { label: 'Picked Up', stepNumber: 3 },
    { label: 'In Transit', stepNumber: 4 },
    { label: 'Delivered', stepNumber: 5 },
  ]
  const totalSteps = activeSteps.length

  return (
    <div className="w-full">
      <div className="flex items-center justify-between relative">
        {/* Background Connecting Lines */}
        <div className="absolute left-6 right-6 top-3 -translate-y-1/2 h-0.5 bg-gray-200 z-0" />
        <div
          className="absolute left-6 top-3 -translate-y-1/2 h-0.5 bg-[#2E7D32] transition-all duration-300 z-0"
          style={{
            width: `${((Math.min(currentStep, totalSteps) - 1) / (Math.max(totalSteps - 1, 1))) * 92}%`,
          }}
        />

        {/* Steps */}
        {activeSteps.map((st) => {
          const isDone = st.stepNumber < currentStep
          const isCurrent = st.stepNumber === currentStep
          const isFuture = st.stepNumber > currentStep

          return (
            <div
              key={st.stepNumber}
              className="flex flex-col items-center relative z-10 text-center flex-1"
            >
              {/* Circle Icon */}
              {isDone ? (
                <div className="w-6 h-6 rounded-full bg-[#2E7D32] text-white flex items-center justify-center shadow-xs">
                  <CheckCircle2 className="w-4 h-4" />
                </div>
              ) : isCurrent ? (
                <div className="w-6 h-6 rounded-full bg-[#2E7D32] text-white flex items-center justify-center font-bold text-xs ring-4 ring-emerald-100 shadow-xs">
                  {st.stepNumber}
                </div>
              ) : (
                <div className="w-6 h-6 rounded-full bg-white border-2 border-gray-300 text-gray-400 flex items-center justify-center text-xs font-semibold">
                  {st.stepNumber}
                </div>
              )}

              {/* Label */}
              <span
                className={`text-[10px] sm:text-[11px] mt-1.5 transition-colors ${
                  isCurrent
                    ? 'font-bold text-[#2E7D32]'
                    : isDone
                    ? 'font-medium text-gray-700'
                    : 'text-gray-400 font-normal'
                }`}
              >
                {st.label}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
