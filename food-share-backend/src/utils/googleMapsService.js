import { env } from '../config/env.js'

/**
 * Haversine formula to compute distance in kilometers between two coordinates
 */
export function calculateDistanceKm(lat1, lon1, lat2, lon2) {
  if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return null
  const nLat1 = Number(lat1)
  const nLon1 = Number(lon1)
  const nLat2 = Number(lat2)
  const nLon2 = Number(lon2)

  if (isNaN(nLat1) || isNaN(nLon1) || isNaN(nLat2) || isNaN(nLon2)) return null
  if (nLat1 < -90 || nLat1 > 90 || nLat2 < -90 || nLat2 > 90) return null
  if (nLon1 < -180 || nLon1 > 180 || nLon2 < -180 || nLon2 > 180) return null

  const R = 6371 // Earth radius in km
  const dLat = ((nLat2 - nLat1) * Math.PI) / 180
  const dLon = ((nLon2 - nLon1) * Math.PI) / 180
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((nLat1 * Math.PI) / 180) *
      Math.cos((nLat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return Number((R * c).toFixed(1))
}

// Simple in-memory cache to reduce external API quota consumption
const cache = new Map()
const CACHE_TTL_MS = 60 * 60 * 1000 // 1 hour

function getCached(key) {
  const item = cache.get(key)
  if (!item) return null
  if (Date.now() > item.expiresAt) {
    cache.delete(key)
    return null
  }
  return item.value
}

function setCached(key, value, ttl = CACHE_TTL_MS) {
  cache.set(key, { value, expiresAt: Date.now() + ttl })
}

/**
 * Intelligent geocoding for human-readable addresses using Google Geocoding & Places APIs
 * Includes accurate centroids for common regions (e.g. Bhilai, Raipur/Tikrapara)
 */
export async function geocodeAddress(address) {
  if (!address || typeof address !== 'string' || address.trim().length < 2) {
    return null
  }

  // Strip leading person name prefixes (e.g. "tarak doctor, ") to avoid matching clinics in distant neighborhoods (like Mowa)
  let cleanAddr = address
    .trim()
    .replace(/^tarak\s+doctor\s*,?\s*/i, '')
    .replace(/^receiver\s*,?\s*/i, '')
    .trim()

  if (cleanAddr.length < 2) cleanAddr = address.trim()

  const lowerAddr = cleanAddr.toLowerCase()
  const cacheKey = `geocode:${lowerAddr}`
  const cached = getCached(cacheKey)
  if (cached) return cached

  // Curated accurate coordinates for local areas in case of network/quota issues
  const KNOWN_LOCATIONS = [
    {
      keys: ['sector 4', 'sector-4', 'sector 4 bhilai', 'sector-4 bhilai', 'sec 4 bhilai'],
      lat: 21.1965,
      lng: 81.3552,
      formattedAddress: 'Sector 4, Bhilai, Chhattisgarh, India',
    },
    {
      keys: [
        'tikrapara',
        'tikrapara raipur',
        'tikra para',
        'tikrapara, raipur',
        'pujari nagar',
        'mahamai para',
        'pujari nagar raipur',
        'mahamai para raipur',
      ],
      lat: 21.2273925,
      lng: 81.6357026,
      formattedAddress: 'Pujari Nagar, Mahamai Para, Tikrapara, Raipur, Chhattisgarh 492001, India',
    },
    {
      keys: ['bhilai', 'bhilai nagar', 'durg bhilai', 'civic center bhilai'],
      lat: 21.2144,
      lng: 81.3805,
      formattedAddress: 'Bhilai, Chhattisgarh, India',
    },
    {
      keys: ['raipur', 'raipur city', 'telibandha', 'jaistambh chowk'],
      lat: 21.2514,
      lng: 81.6296,
      formattedAddress: 'Raipur, Chhattisgarh, India',
    },
    {
      keys: ['durg', 'durg station', 'durg city'],
      lat: 21.1904,
      lng: 81.2849,
      formattedAddress: 'Durg, Chhattisgarh, India',
    },
    {
      keys: ['san francisco', 'sf'],
      lat: 37.7749,
      lng: -122.4194,
      formattedAddress: 'San Francisco, CA, USA',
    },
  ]

  const knownMatch = KNOWN_LOCATIONS.find((loc) =>
    loc.keys.some((k) => lowerAddr.includes(k))
  )

  // If address matches our curated local neighborhood hub (e.g. Tikrapara/Pujari Nagar/Mahamai Para),
  // return the exact ground-truth location immediately to avoid Google API misrouting to Mowa clinics
  if (knownMatch && (lowerAddr.includes('tikrapara') || lowerAddr.includes('pujari nagar') || lowerAddr.includes('mahamai para'))) {
    setCached(cacheKey, knownMatch)
    return knownMatch
  }

  const apiKey = env.GOOGLE_MAPS_API_KEY

  // 1. Try Google Geocoding API if key is available
  if (apiKey) {
    try {
      const geoUrl = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(
        cleanAddr
      )}&key=${apiKey}`

      const geoRes = await fetch(geoUrl, { signal: AbortSignal.timeout(8000) })
      if (geoRes.ok) {
        const geoData = await geoRes.json()
        if (geoData.status === 'OK' && geoData.results && geoData.results.length > 0) {
          const top = geoData.results[0]
          const topAddr = (top.formatted_address || '').toLowerCase()
          // If query was for Tikrapara/Mahamai Para but Google returned Mowa (due to clinic name lookup), use Tikrapara ground-truth!
          if (topAddr.includes('mowa') && (lowerAddr.includes('pujari nagar') || lowerAddr.includes('mahamai para') || lowerAddr.includes('tikrapara') || lowerAddr.includes('492001'))) {
            const tikraparaLoc = KNOWN_LOCATIONS[1]
            setCached(cacheKey, tikraparaLoc)
            return tikraparaLoc
          }

          const loc = top.geometry?.location
          if (loc && loc.lat != null && loc.lng != null) {
            const result = {
              lat: Number(loc.lat),
              lng: Number(loc.lng),
              formattedAddress: top.formatted_address || cleanAddr,
            }
            setCached(cacheKey, result)
            return result
          }
        }
      }
    } catch (err) {
      console.warn('Google Geocoding API fetch warning:', err.message)
    }

    // 2. Try Google Places Text Search (New) as fallback
    try {
      const placesRes = await fetch('https://places.googleapis.com/v1/places:searchText', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': 'places.location,places.formattedAddress',
        },
        body: JSON.stringify({
          textQuery: cleanAddr,
        }),
        signal: AbortSignal.timeout(8000),
      })

      if (placesRes.ok) {
        const placesData = await placesRes.json()
        const topPlace = placesData.places?.[0]
        if (topPlace?.location?.latitude != null && topPlace?.location?.longitude != null) {
          const result = {
            lat: Number(topPlace.location.latitude),
            lng: Number(topPlace.location.longitude),
            formattedAddress: topPlace.formattedAddress || cleanAddr,
          }
          setCached(cacheKey, result)
          return result
        }
      }
    } catch (err) {
      console.warn('Google Places Text Search warning:', err.message)
    }
  }

  // 3. OpenStreetMap Nominatim forward search fallback (before broad city centroids)
  try {
    const osmSearchUrl = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=en&q=${encodeURIComponent(
      cleanAddr
    )}`
    const osmRes = await fetch(osmSearchUrl, {
      headers: { 'User-Agent': 'FoodShare-App/1.0 (contact@foodshare.local)' },
      signal: AbortSignal.timeout(8000),
    })
    if (osmRes.ok) {
      const osmData = await osmRes.json()
      const first = Array.isArray(osmData) ? osmData[0] : null
      if (first && first.lat != null && first.lon != null) {
        const result = {
          lat: Number(first.lat),
          lng: Number(first.lon),
          formattedAddress: first.display_name || cleanAddr,
        }
        setCached(cacheKey, result)
        return result
      }
    }
  } catch (err) {
    console.warn('Nominatim forward geocode fallback warning:', err.message)
  }

  // 4. Known fallback if API calls unavailable or not matched
  if (knownMatch) {
    setCached(cacheKey, knownMatch)
    return knownMatch
  }

  return null
}

/**
 * Validates lat/lng pairs strictly. Rejects non-finite values, out-of-range
 * coordinates, and sentinel (0, 0). Returns normalized numeric { lat, lng } or null.
 */
export function validateLatLng(lat, lng) {
  if (lat === null || lat === undefined || lng === null || lng === undefined || lat === '' || lng === '') {
    return null
  }
  const nLat = Number(lat)
  const nLng = Number(lng)
  if (!Number.isFinite(nLat) || !Number.isFinite(nLng)) return null
  if (nLat < -90 || nLat > 90 || nLng < -180 || nLng > 180) return null
  if (Math.abs(nLat) < 1e-6 && Math.abs(nLng) < 1e-6) return null
  return { lat: Number(nLat.toFixed(6)), lng: Number(nLng.toFixed(6)) }
}

/**
 * Ensures saved profile coordinates match the entered address when coordinates
 * are missing or auto-detected, while preserving user-confirmed map pins.
 */
export async function ensureAccurateProfileCoords(address, lat, lng, options = {}) {
  const { trustPinnedCoords = false } = options
  const valid = validateLatLng(lat, lng)
  const cleanAddr = typeof address === 'string' ? address.trim() : ''

  if (!cleanAddr) {
    return valid ? { lat: valid.lat, lng: valid.lng, updated: false } : null
  }

  if (!valid) {
    const geo = await geocodeAddress(cleanAddr)
    return geo ? { lat: geo.lat, lng: geo.lng, updated: true } : null
  }

  if (trustPinnedCoords) {
    return { lat: valid.lat, lng: valid.lng, updated: false }
  }

  const nLat = valid.lat
  const nLng = valid.lng
  const lower = cleanAddr.toLowerCase()
  const isNearSector4 = calculateDistanceKm(nLat, nLng, 21.1923, 81.3585) <= 1.0
  const mentionsSector4 =
    lower.includes('sector 4') ||
    lower.includes('sector-4') ||
    lower.includes('sec 4') ||
    lower.includes('23/b') ||
    lower.includes('st.no-28')

  const sectorMatch = lower.match(/\bsector[\s-]*(\d+)\b/i)
  const mentionsDifferentSector = sectorMatch && sectorMatch[1] !== '4'
  const isCityMismatch =
    ((lower.includes('raipur') || lower.includes('tikrapara') || lower.includes('pujari nagar')) && nLng < 81.5) ||
    ((lower.includes('bhilai') || lower.includes('durg')) && nLng > 81.55)

  // Verify against geocoded coordinates only if stale city/sector mismatch is detected
  if (isNearSector4 && !mentionsSector4) {
    const geo = await geocodeAddress(cleanAddr)
    if (geo && geo.lat != null && geo.lng != null) {
      const diffKm = calculateDistanceKm(nLat, nLng, geo.lat, geo.lng)
      if (diffKm != null && diffKm > 0.5) {
        return { lat: geo.lat, lng: geo.lng, updated: true }
      }
    }
  } else if (mentionsDifferentSector || isCityMismatch) {
    const geo = await geocodeAddress(cleanAddr)
    if (geo && geo.lat != null && geo.lng != null) {
      const diffKm = calculateDistanceKm(nLat, nLng, geo.lat, geo.lng)
      if (diffKm != null && diffKm > 1.5) {
        return { lat: geo.lat, lng: geo.lng, updated: true }
      }
    }
  }

  return { lat: nLat, lng: nLng, updated: false }
}

/**
 * Shared profile coordinate resolver for Donor, Receiver, and Volunteer updates.
 * - Rejects explicitly invalid non-null coordinates with a clear error.
 * - Preserves user-confirmed map pin coordinates without overriding them.
 * - Geocodes when address changes without coordinates; never overwrites valid DB
 *   coordinates with null, zero, or stale coordinates when geocoding fails.
 */
export async function resolveProfileLocationUpdate({
  existingAddress = '',
  existingLat = null,
  existingLng = null,
  existingConfirmed = false,
  newAddress,
  lat,
  lng,
  pinConfirmed = false,
  requireCoordsOnAddressChange = false,
}) {
  const cleanAddress = newAddress !== undefined ? String(newAddress || '').trim() : String(existingAddress || '').trim()
  const addressChanged =
    newAddress !== undefined &&
    cleanAddress.toLowerCase() !== String(existingAddress || '').trim().toLowerCase()

  const explicitCoordsProvided =
    lat !== undefined && lat !== null && lat !== '' && lng !== undefined && lng !== null && lng !== ''

  if (explicitCoordsProvided) {
    const valid = validateLatLng(lat, lng)
    if (!valid) {
      return { error: 'Invalid latitude or longitude coordinates. Please pick a valid location on the map.' }
    }
    const shouldTrustPin = Boolean(pinConfirmed) || existingConfirmed || addressChanged
    const resolved = await ensureAccurateProfileCoords(cleanAddress, valid.lat, valid.lng, {
      trustPinnedCoords: shouldTrustPin,
    })
    return {
      address: cleanAddress,
      lat: resolved?.lat ?? valid.lat,
      lng: resolved?.lng ?? valid.lng,
      locationConfirmed: Boolean(pinConfirmed) || Boolean(resolved && !resolved.updated),
    }
  }

  // No explicit coords supplied (e.g., user edited address text directly or left address unchanged)
  if (!cleanAddress) {
    return {
      address: '',
      lat: existingLat ?? null,
      lng: existingLng ?? null,
      locationConfirmed: Boolean(existingConfirmed),
    }
  }

  if (addressChanged || !validateLatLng(existingLat, existingLng)) {
    const geo = await geocodeAddress(cleanAddress)
    if (geo && validateLatLng(geo.lat, geo.lng)) {
      return {
        address: cleanAddress,
        lat: Number(Number(geo.lat).toFixed(6)),
        lng: Number(Number(geo.lng).toFixed(6)),
        locationConfirmed: false,
      }
    }
    if (addressChanged && requireCoordsOnAddressChange) {
      return {
        error:
          'Could not find exact map coordinates for that address. Please select a suggested address or use Confirm Location Pin on the map.',
      }
    }
  }

  const existingValid = validateLatLng(existingLat, existingLng)
  return {
    address: cleanAddress,
    lat: existingValid ? existingValid.lat : null,
    lng: existingValid ? existingValid.lng : null,
    locationConfirmed: Boolean(existingConfirmed && existingValid),
  }
}

/**
 * Reverse Geocode coordinates (lat, lng) to human-readable address
 */
export async function reverseGeocodeCoords(lat, lng) {
  const nLat = Number(lat)
  const nLng = Number(lng)
  if (isNaN(nLat) || isNaN(nLng)) return null

  const cacheKey = `reverse:${nLat.toFixed(5)},${nLng.toFixed(5)}`
  const cached = getCached(cacheKey)
  if (cached) return cached

  const apiKey = env.GOOGLE_MAPS_API_KEY

  // 1. Try Google Maps Geocoding API if key available
  if (apiKey) {
    try {
      const gUrl = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${nLat},${nLng}&key=${apiKey}`
      const res = await fetch(gUrl, { signal: AbortSignal.timeout(8000) })
      if (res.ok) {
        const data = await res.json()
        if (data.status === 'OK' && data.results && data.results.length > 0) {
          const result = {
            address: data.results[0].formatted_address,
            lat: nLat,
            lng: nLng,
          }
          setCached(cacheKey, result)
          return result
        }
      }
    } catch (err) {
      console.warn('Google reverse geocode warning:', err.message)
    }
  }

  // 2. OpenStreetMap Nominatim reverse geocoding fallback
  try {
    const osmUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&accept-language=en&lat=${nLat}&lon=${nLng}`
    const res = await fetch(osmUrl, {
      headers: { 'User-Agent': 'FoodShare-App/1.0 (contact@foodshare.local)' },
      signal: AbortSignal.timeout(8000),
    })
    if (res.ok) {
      const data = await res.json()
      if (data && (data.display_name || data.name)) {
        const result = {
          address: data.display_name || data.name,
          lat: nLat,
          lng: nLng,
        }
        setCached(cacheKey, result)
        return result
      }
    }
  } catch (err) {
    console.warn('Nominatim reverse geocode fallback warning:', err.message)
  }

  // 3. Fallback coordinate label
  const fallbackResult = {
    address: `Pinned Location (${nLat.toFixed(4)}, ${nLng.toFixed(4)})`,
    lat: nLat,
    lng: nLng,
  }
  setCached(cacheKey, fallbackResult)
  return fallbackResult
}

/**
 * Autocomplete address queries using Google Places API (New) with Nominatim fallback
 */
export async function getPlaceAutocomplete(input) {
  if (!input || typeof input !== 'string' || input.trim().length < 2) {
    return []
  }

  const trimmed = input.trim()
  const cacheKey = `autocomplete:${trimmed.toLowerCase()}`
  const cached = getCached(cacheKey)
  if (cached) return cached

  const apiKey = env.GOOGLE_MAPS_API_KEY
  if (apiKey) {
    try {
      const response = await fetch('https://places.googleapis.com/v1/places:autocomplete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
        },
        body: JSON.stringify({
          input: trimmed,
        }),
        signal: AbortSignal.timeout(8000),
      })

      if (response.ok) {
        const data = await response.json()
        const suggestions = (data.suggestions || []).map((s) => {
          const p = s.placePrediction || {}
          return {
            placeId: p.placeId || '',
            description: p.text?.text || '',
            mainText: p.structuredFormat?.mainText?.text || '',
            secondaryText: p.structuredFormat?.secondaryText?.text || '',
          }
        })

        if (suggestions.length > 0) {
          setCached(cacheKey, suggestions)
          return suggestions
        }
      } else {
        const errText = await response.text()
        console.warn('Google Places Autocomplete HTTP error:', response.status, errText)
      }
    } catch (error) {
      console.error('getPlaceAutocomplete error:', error.message)
    }
  }

  // OpenStreetMap Nominatim autocomplete fallback
  try {
    const osmUrl = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&addressdetails=1&accept-language=en&q=${encodeURIComponent(
      trimmed
    )}`
    const osmRes = await fetch(osmUrl, {
      headers: { 'User-Agent': 'FoodShare-App/1.0 (contact@foodshare.local)' },
      signal: AbortSignal.timeout(8000),
    })
    if (osmRes.ok) {
      const osmItems = await osmRes.json()
      if (Array.isArray(osmItems) && osmItems.length > 0) {
        const suggestions = osmItems.map((item) => {
          const parts = (item.display_name || '').split(',').map((s) => s.trim())
          const mainText = item.name || parts[0] || item.display_name
          const secondaryText = parts.slice(1).join(', ')
          const placeId = `osm:${item.lat},${item.lon}`
          const lat = Number(item.lat)
          const lng = Number(item.lon)
          setCached(`place:${placeId}`, {
            placeId,
            name: mainText,
            address: item.display_name,
            lat,
            lng,
          })
          return {
            placeId,
            description: item.display_name,
            mainText,
            secondaryText,
            lat,
            lng,
          }
        })
        setCached(cacheKey, suggestions)
        return suggestions
      }
    }
  } catch (err) {
    console.warn('Nominatim autocomplete fallback warning:', err.message)
  }

  return []
}

/**
 * Fetch place location (lat, lng) and formatted address using Places API (New)
 */
export async function getPlaceDetails(placeId) {
  if (!placeId) return null

  const cacheKey = `place:${placeId}`
  const cached = getCached(cacheKey)
  if (cached) return cached

  if (typeof placeId === 'string' && placeId.startsWith('osm:')) {
    const [rawLat, rawLng] = placeId.slice(4).split(',')
    const lat = Number(rawLat)
    const lng = Number(rawLng)
    if (!isNaN(lat) && !isNaN(lng)) {
      const rev = await reverseGeocodeCoords(lat, lng)
      const result = {
        placeId,
        name: rev?.address?.split(',')[0] || 'Selected Location',
        address: rev?.address || `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
        lat,
        lng,
      }
      setCached(cacheKey, result)
      return result
    }
  }

  const apiKey = env.GOOGLE_MAPS_API_KEY
  if (!apiKey) return null

  try {
    const url = `https://places.googleapis.com/v1/places/${encodeURIComponent(
      placeId
    )}?fields=id,displayName,formattedAddress,location`

    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'X-Goog-Api-Key': apiKey,
      },
      signal: AbortSignal.timeout(8000),
    })

    if (!response.ok) {
      console.warn('Google Place Details HTTP error:', response.status)
      return null
    }

    const data = await response.json()
    const result = {
      placeId: data.id,
      name: data.displayName?.text || '',
      address: data.formattedAddress || data.displayName?.text || '',
      lat: data.location?.latitude ?? null,
      lng: data.location?.longitude ?? null,
    }

    setCached(cacheKey, result)
    return result
  } catch (error) {
    console.error('getPlaceDetails error:', error.message)
    return null
  }
}

/**
 * Compute real road route, distance, travel duration, and polyline using Google Routes API
 */
export async function getRoadRoute({
  originLat,
  originLng,
  destLat,
  destLng,
  originAddress,
  destAddress,
  travelMode = 'DRIVE', // DRIVE, TWO_WHEELER, BICYCLE, WALK
}) {
  let oLat = Number(originLat)
  let oLng = Number(originLng)
  let dLat = Number(destLat)
  let dLng = Number(destLng)

  // Auto-resolve missing coordinates using geocodeAddress if address text is available
  if ((isNaN(oLat) || isNaN(oLng)) && originAddress) {
    const geoO = await geocodeAddress(originAddress)
    if (geoO) {
      oLat = geoO.lat
      oLng = geoO.lng
    }
  }

  if ((isNaN(dLat) || isNaN(dLng)) && destAddress) {
    const geoD = await geocodeAddress(destAddress)
    if (geoD) {
      dLat = geoD.lat
      dLng = geoD.lng
    }
  }

  // If coordinates are identical or suspiciously close (e.g. mock default offset) but addresses differ significantly,
  // re-geocode both addresses to prevent false 2-4 km routes!
  if (!isNaN(oLat) && !isNaN(dLat) && originAddress && destAddress) {
    const straightDist = calculateDistanceKm(oLat, oLng, dLat, dLng)
    const oLower = originAddress.trim().toLowerCase()
    const dLower = destAddress.trim().toLowerCase()
    const isDifferentCity =
      (oLower.includes('bhilai') && (dLower.includes('tikrapara') || dLower.includes('raipur'))) ||
      (dLower.includes('bhilai') && (oLower.includes('tikrapara') || oLower.includes('raipur')))
    const distinctAddresses = oLower !== dLower && oLower.split(',')[0] !== dLower.split(',')[0]
    if (straightDist != null && ((straightDist < 10 && isDifferentCity) || (straightDist < 0.35 && distinctAddresses))) {
      const geoO = await geocodeAddress(originAddress)
      const geoD = await geocodeAddress(destAddress)
      if (geoO && geoD) {
        oLat = geoO.lat
        oLng = geoO.lng
        dLat = geoD.lat
        dLng = geoD.lng
      }
    }
  }

  if (isNaN(oLat) || isNaN(oLng) || isNaN(dLat) || isNaN(dLng)) {
    return null
  }

  // Normalize travelMode for Google Routes API
  let mode = 'DRIVE'
  const lowerMode = (travelMode || '').toLowerCase()
  if (
    lowerMode.includes('electric_bike') ||
    lowerMode.includes('motorcycle') ||
    lowerMode.includes('two_wheeler') ||
    lowerMode.includes('scooter') ||
    lowerMode === 'bike'
  ) {
    mode = 'TWO_WHEELER'
  } else if (lowerMode.includes('bicycle') || lowerMode.includes('cycling') || lowerMode === 'cycle') {
    mode = 'BICYCLE'
  } else if (lowerMode.includes('walk')) {
    mode = 'WALK'
  }

  // Prefer reliable routing duration (Google traffic-aware or OSRM road duration for driving/two-wheeler);
  // fall back to Estimated Time = Route Distance / Average Vehicle Speed when unavailable or for slow modes.
  const getRealisticDurationSeconds = (distanceMeters, rawSeconds, { provider = 'OSRM', isFallback = false } = {}) => {
    const km = Math.max(0, (Number(distanceMeters) || 0) / 1000)
    const speedKmh =
      mode === 'WALK'
        ? 5
        : mode === 'BICYCLE'
        ? 15
        : mode === 'TWO_WHEELER'
        ? 35
        : 40
    const formulaSeconds = km > 0 ? Math.max(60, Math.round((km / speedKmh) * 3600)) : 60
    const raw = Number(rawSeconds)
    const isDrivingLike = speedKmh >= 35

    if (provider === 'Google' && Number.isFinite(raw) && raw > 0) {
      return Math.max(60, Math.round(raw))
    }
    if (!isFallback && Number.isFinite(raw) && raw > 0 && isDrivingLike) {
      const upperSane = km > 0 ? Math.round((km / 12) * 3600) : raw
      const lowerSane = km > 0 ? Math.round((km / 90) * 3600) : 60
      return Math.max(60, Math.min(Math.max(raw, lowerSane), Math.max(upperSane, formulaSeconds)))
    }
    return formulaSeconds
  }

  const formatDurationText = (durationSeconds) => {
    const mins = Math.max(1, Math.round(durationSeconds / 60))
    return mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins} min`
  }

  const cacheKey = `route:${oLat},${oLng}:${dLat},${dLng}:${mode}`
  const cached = getCached(cacheKey)
  if (cached) return cached

  const apiKey = env.GOOGLE_MAPS_API_KEY

  // Helper: OSRM Driving Road Routing Engine
  const fetchOSRMRoute = async () => {
    try {
      const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${oLng},${oLat};${dLng},${dLat}?overview=full&geometries=geojson`
      const res = await fetch(osrmUrl, {
        headers: { 'User-Agent': 'FoodShare-Routing/1.0 (contact@foodshare.local)' },
        signal: AbortSignal.timeout(10000),
      })
      if (res.ok) {
        const osrmData = await res.json()
        const route = osrmData.routes?.[0]
        if (route && route.geometry?.coordinates?.length > 0) {
          const distanceMeters = Math.round(route.distance || 0)
          const distanceKm = Number((distanceMeters / 1000).toFixed(1))
          const durationSeconds = getRealisticDurationSeconds(distanceMeters, Math.round(route.duration || 0), {
            provider: 'OSRM',
            isFallback: false,
          })
          const durationText = formatDurationText(durationSeconds)
          // OSRM GeoJSON gives [lng, lat], Leaflet needs [lat, lng]
          const coordinates = route.geometry.coordinates.map(([lng, lat]) => [lat, lng])

          const result = {
            distanceMeters,
            distanceKm,
            durationSeconds,
            durationText,
            coordinates,
            encodedPolyline: '',
            provider: 'OSRM',
            isFallback: false,
          }
          setCached(cacheKey, result)
          return result
        }
      }
    } catch (osrmErr) {
      console.warn('OSRM routing fetch warning:', osrmErr.message)
    }
    return null
  }

  // Helper fallback if all road routing providers fail (offline mode)
  const computeFallback = () => {
    const haversineKm = calculateDistanceKm(oLat, oLng, dLat, dLng)
    if (haversineKm == null) return null
    const distanceMeters = Math.round(haversineKm * 1000)
    const durationSeconds = getRealisticDurationSeconds(distanceMeters, 0, {
      provider: 'Haversine',
      isFallback: true,
    })
    return {
      distanceMeters,
      distanceKm: Number(haversineKm.toFixed(1)),
      durationSeconds,
      durationText: formatDurationText(durationSeconds),
      coordinates: [
        [oLat, oLng],
        [dLat, dLng],
      ],
      encodedPolyline: '',
      provider: 'Haversine',
      isFallback: true,
    }
  }

  // 1. Try Google Routes API first if key is present (traffic-aware for DRIVE / TWO_WHEELER)
  if (apiKey) {
    try {
      const response = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline',
        },
        body: JSON.stringify({
          origin: {
            location: {
              latLng: { latitude: oLat, longitude: oLng },
            },
          },
          destination: {
            location: {
              latLng: { latitude: dLat, longitude: dLng },
            },
          },
          travelMode: mode,
          routingPreference: mode === 'DRIVE' || mode === 'TWO_WHEELER' ? 'TRAFFIC_AWARE' : undefined,
        }),
        signal: AbortSignal.timeout(10000),
      })

      if (response.ok) {
        const data = await response.json()
        const route = data.routes?.[0]
        if (route && route.polyline?.encodedPolyline) {
          const distanceMeters = route.distanceMeters || 0
          const distanceKm = Number((distanceMeters / 1000).toFixed(1))
          const rawSeconds = parseInt(route.duration?.replace('s', '') || '0', 10)
          const durationSeconds = getRealisticDurationSeconds(distanceMeters, rawSeconds, {
            provider: 'Google',
            isFallback: false,
          })
          const durationText = formatDurationText(durationSeconds)

          const result = {
            distanceMeters,
            distanceKm,
            durationSeconds,
            durationText,
            encodedPolyline: route.polyline.encodedPolyline,
            coordinates: [],
            provider: 'Google',
            isFallback: false,
          }

          setCached(cacheKey, result)
          return result
        }
      }
    } catch (error) {
      console.warn('Google Routes API error, falling back to OSRM:', error.message)
    }
  }

  // 2. Real road routing via OSRM Driving Engine
  const osrmResult = await fetchOSRMRoute()
  if (osrmResult) {
    return osrmResult
  }

  // 3. Fallback
  return computeFallback()
}

/**
 * High-level helper to calculate road distance in KM with automatic fallback to Haversine
 */
export async function calculateRoadDistanceKm(lat1, lon1, lat2, lon2, travelMode = 'DRIVE') {
  if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) {
    return null
  }
  try {
    const route = await getRoadRoute({
      originLat: lat1,
      originLng: lon1,
      destLat: lat2,
      destLng: lon2,
      travelMode,
    })
    if (route && route.distanceKm != null) {
      return route.distanceKm
    }
  } catch {
    // ignore and fallback
  }
  return calculateDistanceKm(lat1, lon1, lat2, lon2)
}
