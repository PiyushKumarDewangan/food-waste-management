import apiClient from './apiClient'

/**
 * Geocode a human-readable address to latitude, longitude and formatted address
 */
export async function geocodeAddress(address) {
  if (!address || typeof address !== 'string' || address.trim().length < 2) return null
  const trimmed = address.trim()
  try {
    const res = await apiClient.get(`/maps/geocode?address=${encodeURIComponent(trimmed)}`)
    if (res?.data?.location?.lat != null && res?.data?.location?.lng != null) {
      return res.data.location
    }
  } catch (error) {
    console.warn('geocodeAddress failed, trying OpenStreetMap Nominatim:', error.message)
  }

  try {
    const osmRes = await fetch(
      `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=en&q=${encodeURIComponent(trimmed)}`
    )
    if (osmRes.ok) {
      const data = await osmRes.json()
      const first = Array.isArray(data) ? data[0] : null
      if (first?.lat != null && first?.lon != null) {
        return {
          lat: Number(first.lat),
          lng: Number(first.lon),
          formattedAddress: first.display_name || trimmed,
        }
      }
    }
  } catch (err) {
    console.warn('Direct Nominatim geocode failed:', err.message)
  }

  return null
}

/**
 * Autocomplete address query via backend Google Places proxy (with OpenStreetMap Nominatim fallback)
 */
export async function getAddressSuggestions(query) {
  if (!query || query.trim().length < 2) return []
  const trimmed = query.trim()
  try {
    const res = await apiClient.get(`/maps/autocomplete?input=${encodeURIComponent(trimmed)}`)
    const list = res?.data?.suggestions || []
    if (list.length > 0) return list
  } catch (error) {
    console.warn('getAddressSuggestions failed, trying OpenStreetMap Nominatim:', error.message)
  }

  try {
    const osmRes = await fetch(
      `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&addressdetails=1&accept-language=en&q=${encodeURIComponent(trimmed)}`
    )
    if (osmRes.ok) {
      const items = await osmRes.json()
      if (Array.isArray(items)) {
        return items.map((item) => {
          const parts = (item.display_name || '').split(',').map((s) => s.trim())
          return {
            placeId: `osm:${item.lat},${item.lon}`,
            description: item.display_name,
            mainText: item.name || parts[0] || item.display_name,
            secondaryText: parts.slice(1).join(', '),
            lat: Number(item.lat),
            lng: Number(item.lon),
          }
        })
      }
    }
  } catch (err) {
    console.warn('Direct Nominatim autocomplete failed:', err.message)
  }

  return []
}

/**
 * Fetch coordinates and formatted address for a selected place
 */
export async function getPlaceLocation(placeId, suggestion = null) {
  if (suggestion && suggestion.lat != null && suggestion.lng != null) {
    return {
      placeId: suggestion.placeId || placeId,
      name: suggestion.mainText || '',
      address: suggestion.description || suggestion.mainText || '',
      lat: Number(suggestion.lat),
      lng: Number(suggestion.lng),
    }
  }
  if (!placeId) return null
  try {
    const res = await apiClient.get(`/maps/place-details?placeId=${encodeURIComponent(placeId)}`)
    return res?.data?.details || null
  } catch (error) {
    console.warn('getPlaceLocation failed:', error.message)
    return null
  }
}

/**
 * Reverse geocode coordinates to a human-readable street address
 */
export async function reverseGeocodeCoords(lat, lng) {
  if (lat == null || lng == null || isNaN(Number(lat)) || isNaN(Number(lng))) return null
  const nLat = Number(lat)
  const nLng = Number(lng)
  try {
    const res = await apiClient.get(`/maps/reverse-geocode?lat=${nLat}&lng=${nLng}`)
    const loc = res?.data?.location
    if (loc?.address && !loc.address.startsWith('Pinned Location (')) {
      return loc
    }
  } catch (error) {
    console.warn('reverseGeocodeCoords failed, trying OpenStreetMap Nominatim:', error.message)
  }

  try {
    const osmRes = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&accept-language=en&lat=${nLat}&lon=${nLng}`
    )
    if (osmRes.ok) {
      const data = await osmRes.json()
      if (data?.display_name || data?.name) {
        return {
          address: data.display_name || data.name,
          lat: nLat,
          lng: nLng,
        }
      }
    }
  } catch (err) {
    console.warn('Direct Nominatim reverse geocode failed:', err.message)
  }

  return {
    address: `Pinned Location (${nLat.toFixed(4)}, ${nLng.toFixed(4)})`,
    lat: nLat,
    lng: nLng,
  }
}

function getModeSpeedKmh(travelMode = 'DRIVE') {
  const lowerMode = (travelMode || '').toLowerCase()
  if (lowerMode.includes('walk')) return 5
  if (lowerMode.includes('bicycle') || lowerMode.includes('cycling') || lowerMode === 'cycle') return 15
  if (
    lowerMode.includes('motorcycle') ||
    lowerMode.includes('two_wheeler') ||
    lowerMode.includes('electric_bike') ||
    lowerMode.includes('scooter') ||
    lowerMode === 'bike'
  ) {
    return 35
  }
  return 40
}

export function formatEtaDurationText(totalSeconds) {
  const mins = Math.max(1, Math.round((Number(totalSeconds) || 0) / 60))
  return mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins} min`
}

function normalizeRealisticRouteDuration(route, travelMode = 'DRIVE') {
  if (!route) return route
  const distanceKm =
    route.distanceKm != null
      ? Number(route.distanceKm)
      : route.distanceMeters != null
      ? Number(route.distanceMeters) / 1000
      : 0

  const speedKmh = getModeSpeedKmh(travelMode)
  const formulaSeconds = distanceKm > 0 ? Math.max(60, Math.round((distanceKm / speedKmh) * 3600)) : 60
  const rawSeconds = Number(route.durationSeconds)
  const isDrivingLike = speedKmh >= 35
  const providerStr = (route.provider || '').toLowerCase()
  const isGoogle = providerStr.includes('google')

  // Prefer traffic-aware Google duration; for OSRM (which routes at car driving speed),
  // use provider duration when driving/motorcycle unless missing or unrealistically skewed,
  // and use distance / modeSpeed for slow modes (walking / push bicycle).
  let durationSeconds
  if (isGoogle && Number.isFinite(rawSeconds) && rawSeconds > 0) {
    durationSeconds = Math.max(60, Math.round(rawSeconds))
  } else if (!route.isFallback && Number.isFinite(rawSeconds) && rawSeconds > 0 && isDrivingLike) {
    // Bound extreme OSRM edge cases (>100 km/h average or <10 km/h gridlock artifact) while keeping real road times
    const upperSane = distanceKm > 0 ? Math.round((distanceKm / 12) * 3600) : rawSeconds
    const lowerSane = distanceKm > 0 ? Math.round((distanceKm / 90) * 3600) : 60
    durationSeconds = Math.max(60, Math.min(Math.max(rawSeconds, lowerSane), Math.max(upperSane, formulaSeconds)))
  } else {
    durationSeconds = formulaSeconds
  }

  return {
    ...route,
    durationSeconds,
    durationText: formatEtaDurationText(durationSeconds),
  }
}

/**
 * Compute road route geometry, road distance and ETA duration.
 * Tries backend routing endpoint first, with resilient direct client-side OSRM fallback
 * so road routes ALWAYS render without requiring a paid or billed Google API key.
 */
export async function getRoadRoute({
  originLat,
  originLng,
  destLat,
  destLng,
  originAddress,
  destAddress,
  travelMode = 'DRIVE',
}) {
  // 1. Try backend road routing endpoint first
  try {
    const res = await apiClient.post('/maps/route', {
      originLat,
      originLng,
      destLat,
      destLng,
      originAddress,
      destAddress,
      travelMode,
    })
    if (res?.data?.route) {
      return normalizeRealisticRouteDuration(res.data.route, travelMode)
    }
  } catch (error) {
    console.warn('Backend /maps/route failed or unauthorized, falling back to direct browser OSRM:', error.message)
  }

  // 2. Direct client-side OSRM Driving Engine fallback (requires ZERO API key, 100% free, open CORS)
  if (originLat != null && originLng != null && destLat != null && destLng != null) {
    try {
      const oLat = Number(originLat)
      const oLng = Number(originLng)
      const dLat = Number(destLat)
      const dLng = Number(destLng)
      if (!isNaN(oLat) && !isNaN(oLng) && !isNaN(dLat) && !isNaN(dLng)) {
        const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${oLng},${oLat};${dLng},${dLat}?overview=full&geometries=geojson`
        const osrmRes = await fetch(osrmUrl)
        if (osrmRes.ok) {
          const data = await osrmRes.json()
          const r = data?.routes?.[0]
          if (r && r.geometry?.coordinates?.length > 0) {
            const distanceMeters = Math.round(r.distance || 0)
            const distanceKm = Number((distanceMeters / 1000).toFixed(1))
            const rawDurationSeconds = Math.round(r.duration || (distanceKm / 35) * 3600)
            // OSRM GeoJSON is [lng, lat], Leaflet polyline needs [lat, lng]
            const coordinates = r.geometry.coordinates.map(([lng, lat]) => [lat, lng])
            return normalizeRealisticRouteDuration(
              {
                distanceMeters,
                distanceKm,
                durationSeconds: rawDurationSeconds,
                coordinates,
                encodedPolyline: '',
                provider: 'OSRM Driving Engine (Free Open Road Routing)',
                isFallback: false,
              },
              travelMode
            )
          }
        }
      }
    } catch (osrmDirectErr) {
      console.warn('Direct browser OSRM routing failed:', osrmDirectErr.message)
    }
  }

  return null
}
