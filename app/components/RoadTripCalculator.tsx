'use client'

import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { Button } from '../../components/ui/button'
import { Card, CardContent } from '../../components/ui/card'
import { Alert, AlertDescription } from '../../components/ui/alert'
import { MapPin, Car, DollarSign, Route, Info, Navigation, Loader2 } from 'lucide-react'
import DynamicRoadTripMap from './DynamicRoadTripMap'
import RoadTripVehicleEfficiency from './RoadTripVehicleEfficiency'
import RoadTripCosts from './RoadTripCosts'
import AddressAutocomplete from './AddressAutocomplete'
import RoadTripDirections from './RoadTripDirections'
import { Coordinates, RouteData, geocodeAddress, calculateRoute } from '../utils/routingService'
import { RoadTripTollsInput } from './RoadTripTollsInput'
import POIControlsBar from './POIControlsBar'
import POIDetailPanel from './POIDetailPanel'
import { POI } from '../utils/overpassService'
import { initPOIControlSync, cleanupPOIControlSync } from '../utils/poiControlSync'
import { fetchPOIDetails } from '../utils/tomtomService'
import TabsContainer from './TabsContainer'
import HotelsList from './HotelsList'
import Stay22Map from './Stay22Map'
import AttractionsList from './AttractionsList'
import WhereToStayPanel, { StayOption } from './WhereToStayPanel'
import { computeOvernightStops, stayDatesFor, toISODate } from '../utils/tripStays'
import { generateStay22AllezLink } from '../utils/stay22'

interface HotelArea {
  ok: boolean
  name: string
  address?: string
  lat?: number
  lng?: number
}

interface RoadTripCalculatorProps {
  defaultPrices?: { gasoline: number; diesel: number; electric?: number }
  /** Show the rental car offer (true when RENTAL_CAR_AFFILIATE_URL is set on the server) */
  rentalCars?: boolean
  /** Gas price alert sign-up, rendered by the server page and shown under the results */
  gasAlert?: React.ReactNode
}

export default function RoadTripCalculator({ defaultPrices, rentalCars = false, gasAlert }: RoadTripCalculatorProps = {}) {
  // State for form inputs
  const [startLocation, setStartLocation] = useState('')
  const [endLocation, setEndLocation] = useState('')
  const [tollCost, setTollCost] = useState(0)
  
  // Field-level validation errors
  const [validationErrors, setValidationErrors] = useState({
    startLocation: '',
    endLocation: '',
    vehicleEfficiency: ''
  })
  
  // State for coordinates and route
  const [startCoords, setStartCoords] = useState<Coordinates | null>(null)
  const [endCoords, setEndCoords] = useState<Coordinates | null>(null)
  const [route, setRoute] = useState<RouteData | null>(null)
  
  // State for vehicle efficiency
  const [vehicleEfficiency, setVehicleEfficiency] = useState<any>(null)
  
  // State for costs
  const [costs, setCosts] = useState<{
    fuelCost: number;
    tollCost: number;
    totalCost: number;
    distanceMiles: number;
    distanceKm: number;
    durationHours: number;
  } | null>(null)
  
  // State for tracking API and calculation status
  const [status, setStatus] = useState<{
    loading: boolean;
    error: string | null;
    message: string | null;
    usingFallback: boolean;
  }>({
    loading: false,
    error: null,
    message: null,
    usingFallback: false
  })
  
  // State for debug mode
  const [showDebug, setShowDebug] = useState(false)
  
  // State for directions toggle
  const [showDirections, setShowDirections] = useState(false)
  
  // State for active POI layers - Fix hydration mismatch
  const [activePOILayers, setActivePOILayers] = useState<string[]>(['hotels', 'attractions']);
  
  // State for selected POI for detailed view
  const [selectedPOI, setSelectedPOI] = useState<POI | null>(null);
  
  // Add loading state for POI details
  const [poiLoading, setPOILoading] = useState(false);
  
  // Add a ref for the small screen POI panel
  const smallScreenPOIRef = useRef<HTMLDivElement>(null);
  
  // State for active tab
  const [activeTab, setActiveTab] = useState(0)
  
  // State for hotels from POIs
  const [hotels, setHotels] = useState<POI[]>([])
  
  // State for attractions from Viator
  const [attractions, setAttractions] = useState<POI[]>([])

  // "Where to stay" state — fed to the Stay22 map + booking links so hotel
  // prices/bookings use the traveller's real dates instead of Stay22 defaults.
  const [departureDate, setDepartureDate] = useState('')
  const [destinationNights, setDestinationNights] = useState(1)
  const [adults, setAdults] = useState(2)
  const [selectedStayKey, setSelectedStayKey] = useState('destination')
  // Set after mount so server/client timezones can't cause a hydration mismatch
  const [todayISO, setTodayISO] = useState('')
  useEffect(() => { setTodayISO(toISODate(new Date())) }, [])
  // Where the Stay22 map can actually show hotels for each stay (keyed by
  // stay key). Resolved server-side because Stay22 404s on many raw lat/lngs.
  const [hotelAreas, setHotelAreas] = useState<Record<string, HotelArea>>({})
  // Results container, scrolled into view after a calculation
  const resultsTopRef = useRef<HTMLDivElement>(null)
  
  // Use useEffect for localStorage operations to avoid hydration issues
  useEffect(() => {
    // This only runs on the client after hydration is complete
    try {
      const savedLayers = localStorage.getItem('activePOILayers');
      if (savedLayers) {
        const parsedLayers = JSON.parse(savedLayers);
        if (Array.isArray(parsedLayers) && parsedLayers.length > 0) {
          setActivePOILayers(parsedLayers);
          console.log('Loaded POI layers from localStorage:', parsedLayers);
        }
      }
    } catch (error) {
      console.error('Error loading saved POI layers:', error);
    }
  }, []);
  
  // Add logging for debugging
  useEffect(() => {
    console.log('RoadTripCalculator activePOILayers:', activePOILayers);
  }, [activePOILayers]);
  
  // Initialize POI control synchronization after initial render and when layers change
  useEffect(() => {
    // We use setTimeout to ensure the DOM has been updated
    const initTimer = setTimeout(() => {
      initPOIControlSync();
    }, 500);
    
    // Cleanup function
    return () => {
      clearTimeout(initTimer);
      cleanupPOIControlSync();
    };
  }, [activePOILayers]);
  
  // Track POI changes and extract hotels
  useEffect(() => {
    // This will be populated by ServiceMarkers when it renders POIs
    const poiDataListener = (event: CustomEvent) => {
      if (event.detail && Array.isArray(event.detail.pois)) {
        // Filter to get hotels
        const hotelPOIs = event.detail.pois.filter((poi: POI) => poi.type === 'hotels');
        setHotels(hotelPOIs);
        console.log(`Found ${hotelPOIs.length} hotels`);
        
        // Filter to get attractions
        const attractionPOIs = event.detail.pois.filter((poi: POI) => poi.type === 'attractions');
        setAttractions(attractionPOIs);
        console.log(`Found ${attractionPOIs.length} attractions`);
      }
    };
    
    // Listen for the custom event
    window.addEventListener('poiDataUpdated', poiDataListener as EventListener);
    
    // Cleanup
    return () => {
      window.removeEventListener('poiDataUpdated', poiDataListener as EventListener);
    };
  }, []);
  
  // Function to calculate costs based on route and vehicle data
  const calculateCosts = useCallback((routeData: RouteData, vehicleData: any, tolls: number) => {
    if (!routeData || !vehicleData) return null
    
    try {
      // Convert distance to miles and kilometers
      const distanceKm = routeData.distance / 1000
      const distanceMiles = distanceKm * 0.621371
      
      // Calculate duration in hours
      const durationHours = routeData.duration / 3600
      
      // Calculate fuel cost
      let fuelCost = 0
      
      if (vehicleData.type === 'electric') {
        // For electric vehicles, we need kWh per mile or km
        // standardEfficiency is kWh/100mi in our case
        const kwhPer100Miles = vehicleData.efficiency
        const totalKwh = (distanceMiles / 100) * kwhPer100Miles
        fuelCost = totalKwh * vehicleData.fuelCost
      } else {
        // For gas/diesel, we use MPG or L/100km (converted to MPG)
        // standardEfficiency is MPG in our case
        const gallonsNeeded = distanceMiles / vehicleData.efficiency
        fuelCost = gallonsNeeded * vehicleData.fuelCost
      }
      
      // Calculate total cost
      const totalCost = fuelCost + tolls
      
      return {
        fuelCost,
        tollCost: tolls,
        totalCost,
        distanceMiles,
        distanceKm,
        durationHours
      }
    } catch (error) {
      console.error('Error calculating costs:', error)
      setStatus(prev => ({
        ...prev,
        error: 'Error calculating trip costs. Please check your inputs and try again.',
        loading: false
      }))
      return null
    }
  }, [])
  
  // Reset field errors when inputs change
  useEffect(() => {
    if (validationErrors.startLocation && startLocation.trim()) {
      setValidationErrors(prev => ({ ...prev, startLocation: '' }))
    }
  }, [startLocation, validationErrors.startLocation])
  
  useEffect(() => {
    if (validationErrors.endLocation && endLocation.trim()) {
      setValidationErrors(prev => ({ ...prev, endLocation: '' }))
    }
  }, [endLocation, validationErrors.endLocation])
  
  useEffect(() => {
    if (validationErrors.vehicleEfficiency && vehicleEfficiency) {
      setValidationErrors(prev => ({ ...prev, vehicleEfficiency: '' }))
    }
  }, [vehicleEfficiency, validationErrors.vehicleEfficiency])
  
  // Reset any error when inputs change
  useEffect(() => {
    if (status.error) {
      setStatus(prev => ({ ...prev, error: null }))
    }
  }, [startLocation, endLocation, vehicleEfficiency, status.error])
  
  // Handle toll cost changes
  const handleTollChange = (value: number) => {
    setTollCost(value)
    
    // Recalculate costs if we already have a route
    if (route && vehicleEfficiency) {
      const newCosts = calculateCosts(route, vehicleEfficiency, value)
      if (newCosts) setCosts(newCosts)
    }
  }
  
  // Handle vehicle efficiency changes
  const handleVehicleEfficiencyChange = (data: any) => {
    setVehicleEfficiency(data)
    
    // Recalculate costs if we already have a route
    if (route) {
      const newCosts = calculateCosts(route, data, tollCost)
      if (newCosts) setCosts(newCosts)
    }
  }
  
  // Handle location selection
  const handleStartLocationSelect = (location: string) => {
    setStartLocation(location);
  };
  
  const handleEndLocationSelect = (location: string) => {
    setEndLocation(location);
  };
  
  // Handle form submission
  const handleCalculate = async () => {
    console.log('Calculate button clicked')
    
    // Reset all validation errors
    setValidationErrors({
      startLocation: '',
      endLocation: '',
      vehicleEfficiency: ''
    })
    
    // Validate inputs and set field-specific errors
    let hasError = false
    
    if (!startLocation.trim()) {
      setValidationErrors(prev => ({ ...prev, startLocation: 'Please enter a starting point' }))
      hasError = true
    }
    
    if (!endLocation.trim()) {
      setValidationErrors(prev => ({ ...prev, endLocation: 'Please enter a destination' }))
      hasError = true
    }
    
    if (!vehicleEfficiency) {
      setValidationErrors(prev => ({ ...prev, vehicleEfficiency: 'Please enter vehicle efficiency information' }))
      hasError = true
    }
    
    if (hasError) {
      console.log('Validation failed, field errors set')
      return
    }
    
    // Default to the Hotels tab (index 0) so results lead with the Stay22
    // accommodation map (highest-intent, monetized). Route + cost are one click
    // away on the Directions / Trip Summary tabs.
    setActiveTab(0);
    
    // Start loading
    console.log('Validation passed, starting calculation')
    setStatus({
      loading: true,
      error: null,
      message: 'Calculating route...',
      usingFallback: false
    })
    
    try {
      // Geocode the addresses
      console.log('Geocoding starting point:', startLocation)
      const start = await geocodeAddress(startLocation)
      console.log('Result:', start)
      setStartCoords(start)
      
      console.log('Geocoding destination:', endLocation)
      const end = await geocodeAddress(endLocation)
      console.log('Result:', end)
      setEndCoords(end)
      
      // Calculate the route
      console.log('Calculating route between points')
      const routeData = await calculateRoute(start, end)
      
      // Log route details
      const routePointCount = routeData.routeGeometry?.coordinates?.length || 0;
      console.log('Route calculated with', routePointCount, 'points')
      setRoute(routeData)
      
      // Check if we're using fallback data - a route with only 2 points is just a straight line
      // which means it's either a fallback or the API didn't return proper geometry
      const isFallback = routePointCount <= 2;
      setStatus(prev => ({
        ...prev,
        usingFallback: isFallback,
        message: isFallback ? 
          'Using estimated route (API fallback mode). Distance and time are approximate calculations without considering actual roads or traffic conditions.' : 
          'Route calculated successfully with real API data.'
      }))
      
      // Calculate costs
      console.log('Calculating costs with vehicle efficiency:', vehicleEfficiency.efficiency, vehicleEfficiency.type)
      const costsData = calculateCosts(routeData, vehicleEfficiency, tollCost)
      if (costsData) setCosts(costsData)
      
      // Complete loading
      setStatus(prev => ({
        ...prev,
        loading: false
      }))
    } catch (error) {
      console.error('Error calculating route:', error)
      setStatus({
        loading: false,
        error: 'Error calculating route. Please check your inputs and try again.',
        message: null,
        usingFallback: true
      })
    }
  }
  
  // Handle POI layer changes
  const handlePOILayerChange = (layers: string[]) => {
    console.log('Updating POI layers to:', layers);

    // If the user just turned the Hotels layer on, swap to the Hotels tab (the
    // Stay22 accommodation map) instead of dropping hotel pins on the route map.
    const hotelsJustEnabled = layers.includes('hotels') && !activePOILayers.includes('hotels');

    setActivePOILayers(layers);
    if (hotelsJustEnabled) setActiveTab(0);

    // Persist to localStorage
    try {
      localStorage.setItem('activePOILayers', JSON.stringify(layers));
    } catch (error) {
      console.error('Error saving POI layers:', error);
    }
  };
  
  // Handler for POI selection
  const handlePOISelect = (poi: POI) => {
    // Immediately show the POI with basic information
    setSelectedPOI(poi);
    console.log('Selected POI for detailed view:', poi.name);
    
    // Only scroll on mobile/tablet views
    setTimeout(() => {
      if (window.innerWidth < 1280 && smallScreenPOIRef.current) { // 1280px is the xl breakpoint
        // Prevent scrolling the entire page on desktop
        smallScreenPOIRef.current.scrollIntoView({ 
          behavior: 'smooth',
          block: 'start'
        });
      }
    }, 100);
    
    // If the POI has a TomTom ID, fetch detailed information
    if (poi.tomtomId) {
      setPOILoading(true);
      
      fetchPOIDetails(poi.tomtomId)
        .then(detailsData => {
          // If we have details data, enhance the POI
          if (detailsData && detailsData.results && detailsData.results.length > 0) {
            const poiDetails = detailsData.results[0];
            
            // Extract and format detailed information
            let detailedHours = '';
            if (poiDetails.poi?.openingHours?.timeRanges) {
              try {
                const timeRanges = poiDetails.poi.openingHours.timeRanges;
                const formattedRanges = timeRanges.slice(0, 3).map((range: any) => {
                  return `${range.startTime.date.substring(5)} ${range.startTime.hour}:${String(range.startTime.minute).padStart(2, '0')}-${range.endTime.hour}:${String(range.endTime.minute).padStart(2, '0')}`;
                });
                
                detailedHours = formattedRanges.join(', ') + (timeRanges.length > 3 ? '...' : '');
              } catch (e) {
                console.warn('Error formatting detailed opening hours:', e);
              }
            }
            
            // Create enhanced POI with detailed information
            const enhancedPOI: POI = {
              ...poi,
              tags: {
                ...poi.tags,
                // Override with more detailed information if available
                phone: poiDetails.poi?.phone || poi.tags.phone,
                website: poiDetails.poi?.url || poi.tags.website,
                opening_hours: detailedHours || poi.tags.opening_hours,
                address: poiDetails.address?.freeformAddress || poi.tags.address,
                // Additional information that might be available
                description: poiDetails.poi?.descriptions?.[0]?.text || ''
              }
            };
            
            // Update the selected POI with enhanced information
            setSelectedPOI(enhancedPOI);
            console.log('Enhanced POI with TomTom details');
          }
        })
        .catch(error => {
          console.error('Error fetching detailed POI information:', error);
          // The basic POI is already displayed, so we don't need to do anything
        })
        .finally(() => {
          setPOILoading(false);
        });
    }
  };
  
  // Handler to close POI detail panel
  const handleClosePOIPanel = () => {
    setSelectedPOI(null);
  };
  
  // Handler to set POI as new destination
  const handleSetPOIAsDestination = (poi: POI) => {
    if (poi.tags.address) {
      setEndLocation(poi.name + ', ' + poi.tags.address);
      setSelectedPOI(null);
      
      // Scroll to top to see the destination field
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };
  
  // Handle hotel selection from the hotel list
  const handleHotelSelect = (hotel: POI) => {
    handlePOISelect(hotel);
  }
  
  // Handle attraction selection from the attractions list
  const handleAttractionSelect = (attraction: POI) => {
    handlePOISelect(attraction);
  }
  
  // Overnight stops for long drives (evenly split into ~8h driving days)
  const overnightStops = useMemo(
    () => (route && !status.usingFallback
      ? computeOvernightStops(route.routeGeometry?.coordinates, route.duration, route.distance)
      : []),
    [route, status.usingFallback]
  )

  // Resolve a Stay22-friendly location for the destination and each overnight
  // stop (also gives overnight stops a town name like "Lincoln, NE").
  useEffect(() => {
    setHotelAreas({})
    if (!route || !endCoords) return
    let cancelled = false
    const resolve = (key: string, name: string, pts: { lat: number; lng: number }[]) => {
      const qs = new URLSearchParams()
      if (name) qs.set('name', name)
      qs.set('pts', pts.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join(';'))
      fetch(`/api/places/hotel-area?${qs.toString()}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (cancelled) return
          // On a server error, fall back to raw coordinates (old behaviour)
          const area: HotelArea = data && typeof data.ok === 'boolean'
            ? data
            : { ok: true, name, lat: pts[0].lat, lng: pts[0].lng }
          setHotelAreas((prev) => ({ ...prev, [key]: area }))
        })
        .catch(() => {
          if (!cancelled) setHotelAreas((prev) => ({ ...prev, [key]: { ok: true, name, lat: pts[0].lat, lng: pts[0].lng } }))
        })
    }
    resolve('destination', endLocation, [endCoords])
    overnightStops.forEach((stop) => resolve(`night-${stop.night}`, '', [{ lat: stop.lat, lng: stop.lng }, ...stop.nearby]))
    return () => { cancelled = true }
    // endLocation intentionally omitted: only re-resolve when the route changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, endCoords, overnightStops])

  // Each new route starts on the destination
  useEffect(() => {
    setSelectedStayKey('destination')
  }, [route])

  // After a calculation, bring the results (cost + where to stay) into view —
  // the form collapses, which otherwise leaves the user mid-page.
  useEffect(() => {
    if (route && resultsTopRef.current) {
      const t = setTimeout(() => {
        resultsTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }, 100)
      return () => clearTimeout(t)
    }
  }, [route])

  const stayOptions: StayOption[] = useMemo(() => {
    if (!endCoords) return []
    const nightsOnRoad = overnightStops.length
    const opts: StayOption[] = overnightStops.map((stop) => {
      const key = `night-${stop.night}`
      const area = hotelAreas[key]
      const unitsMetric = vehicleEfficiency?.unitSystem === 'metric'
      const dist = unitsMetric ? `${Math.round(stop.milesIn * 1.609344)} km` : `${Math.round(stop.milesIn)} mi`
      return {
        key,
        title: `Night ${stop.night}`,
        placeName: area?.address || area?.name || '',
        detail: `~${Math.round(stop.hoursIn)}h / ${dist} in`,
        lat: area?.lat ?? stop.lat,
        lng: area?.lng ?? stop.lng,
        address: area?.address,
        mapStatus: !area ? 'resolving' : area.ok ? 'ready' : 'unavailable',
        dates: stayDatesFor(departureDate, { night: stop.night }, nightsOnRoad, destinationNights),
      }
    })
    opts.push({
      key: 'destination',
      title: 'Destination',
      // Prefer the clean town the resolver settled on ("Nashville, TN") over
      // long autocomplete labels ("Metropolitan Government of Nashville-Davidson, ...")
      placeName: hotelAreas.destination?.address || endLocation,
      lat: hotelAreas.destination?.lat ?? endCoords.lat,
      lng: hotelAreas.destination?.lng ?? endCoords.lng,
      address: hotelAreas.destination?.address,
      mapStatus: !hotelAreas.destination ? 'resolving' : hotelAreas.destination.ok ? 'ready' : 'unavailable',
      dates: stayDatesFor(departureDate, 'destination', nightsOnRoad, destinationNights),
    })
    return opts
  }, [endCoords, endLocation, overnightStops, hotelAreas, departureDate, destinationNights, vehicleEfficiency?.unitSystem])

  const selectedStay = stayOptions.find((o) => o.key === selectedStayKey) || stayOptions[stayOptions.length - 1]

  // Check if we have directions to show
  const hasDirections = Boolean(route && route.segments && route.segments[0]?.steps && route.segments[0].steps.length > 0);
  
  // Show the Hotels tab whenever a destination exists. The Hotels tab swaps the
  // big map area to the Stay22 accommodation map, which only needs the destination
  // coords (decoupled from OSM hotel POIs).
  const hasHotels = Boolean(endCoords);

  // The Hotels tab is index 0 in TabsContainer. When it's active we swap the big
  // map area from the route map to the Stay22 hotel map.
  const showHotelMap = hasHotels && activeTab === 0 && Boolean(endCoords);

  // Back to the form (used by the compact button in the cost strip and the fallback button)
  const handleEditTrip = () => {
    setRoute(null);
    setCosts(null);
    setStatus({
      loading: false,
      error: null,
      message: null,
      usingFallback: false
    });
  };
  
  // Check if we have attractions layer active
  const hasAttractions = activePOILayers.includes('attractions') && attractions.length > 0;

  // Mirrors TabsContainer's index logic for the Trip Summary tab
  const summaryTabIndex = (hasHotels ? 1 : 0) + (hasAttractions ? 1 : 0) + (hasDirections ? 1 : 0);

  const formatDuration = (hours: number) => {
    const h = Math.floor(hours)
    const m = Math.round((hours - h) * 60)
    return h > 0 ? `${h}h ${m}m` : `${m}m`
  }
  
  // Offers shown right under the trip cost, where people look after calculating.
  // Hotel: the first night's stop on long drives, otherwise the destination.
  const firstStay = stayOptions[0]
  const firstStayPlace = firstStay ? (firstStay.placeName || '').split(',').slice(0, 2).join(',').trim() : ''
  const hotelOfferLink = firstStay && firstStay.mapStatus !== 'resolving'
    ? generateStay22AllezLink({
        lat: firstStay.address ? undefined : firstStay.lat,
        lng: firstStay.address ? undefined : firstStay.lng,
        address: firstStay.address,
        checkin: firstStay.dates?.checkin,
        checkout: firstStay.dates?.checkout,
        adults,
        campaign: 'roadtrip_results',
      })
    : null
  const startCity = startLocation.split(',').slice(0, 2).join(',').trim()
  const longTrip = (costs?.distanceMiles ?? 0) >= 300

  return (
    <>
    <div className={`flex flex-col ${showHotelMap ? '' : 'xl:flex-row'} min-h-screen`}>
      {/* Form inputs - before calculation - adjusted to fill more space on mobile */}
      {!route && (
        <div className="w-full xl:w-1/3 bg-gradient-to-br from-gray-50 to-blue-50 p-4 sm:p-6 min-h-[1000px] xl:h-screen overflow-y-auto flex flex-col">
          <h2 className="text-xl sm:text-2xl font-bold text-gray-800 dark:text-gray-900 mb-4 sm:mb-6">Road Trip Calculator</h2>
          
          {/* Custom animation styles */}
          <style jsx global>{`
            @keyframes fadeInUp {
              from {
                opacity: 0;
                transform: translateY(10px);
              }
              to {
                opacity: 1;
                transform: translateY(0);
              }
            }
            
            @keyframes pulse-subtle {
              0% {
                box-shadow: 0 0 0 0 rgba(59, 130, 246, 0.1);
              }
              70% {
                box-shadow: 0 0 0 6px rgba(59, 130, 246, 0);
              }
              100% {
                box-shadow: 0 0 0 0 rgba(59, 130, 246, 0);
              }
            }
            
            .card-animate-in {
              animation: fadeInUp 0.4s ease-out forwards;
            }
            
            .input-focus-animation:focus {
              animation: pulse-subtle 1.5s infinite;
            }
          `}</style>
          
          <div className="flex-grow flex flex-col justify-between">
            <div className="space-y-4 sm:space-y-6">
              {/* Route Information */}
              <Card className="bg-white border-none shadow-md rounded-xl mb-3 sm:mb-6 overflow-hidden hover:shadow-lg transition-all duration-300 card-animate-in" style={{ animationDelay: '0ms' }}>
                <CardContent className="p-4 sm:pt-6 sm:px-6">
                  <div className="flex items-start gap-2 mb-3 sm:mb-4">
                    <div className="bg-blue-100 p-2 rounded-lg">
                      <MapPin className="h-5 w-5 text-blue-600" />
                    </div>
                    <h3 className="text-lg sm:text-xl font-semibold text-gray-800">Route Information</h3>
              </div>
              
                  <div className="space-y-3 sm:space-y-4">
                    {/* Destination field first */}
              <div>
                      <label htmlFor="end-location" className="flex items-center gap-1.5 text-sm font-medium text-gray-700 mb-1.5">
                        <span className="inline-flex items-center justify-center bg-red-100 rounded-full p-1">
                          <svg width="14" height="14" viewBox="0 0 28 32" fill="none" xmlns="http://www.w3.org/2000/svg">
                            <rect x="2" y="0" width="4" height="32" fill="#666"/>
                            <rect x="6" y="0" width="20" height="20" fill="#FF3B30"/>
                            <rect x="6" y="0" width="10" height="10" fill="white"/>
                            <rect x="16" y="10" width="10" height="10" fill="white"/>
                          </svg>
                        </span>
                        Destination
                      </label>
                      <div className="relative rounded-md overflow-hidden border-2 border-red-100 shadow-sm">
                <AddressAutocomplete
                  id="end-location"
                          label=""
                  placeholder="Enter city or address"
                  value={endLocation}
                  onChange={setEndLocation}
                  onSelectLocation={handleEndLocationSelect}
                          className="input-focus-animation border-0 bg-red-50/30 focus:bg-white transition-colors"
                          customIcon={
                            <svg width="16" height="16" viewBox="0 0 28 32" fill="none" xmlns="http://www.w3.org/2000/svg" className="scale-90">
                              <rect x="2" y="0" width="4" height="32" fill="#666"/>
                              <rect x="6" y="0" width="20" height="20" fill="#FF3B30"/>
                              <rect x="6" y="0" width="10" height="10" fill="white"/>
                              <rect x="16" y="10" width="10" height="10" fill="white"/>
                            </svg>
                          }
                />
                      </div>
                {validationErrors.endLocation && (
                        <div className="text-red-500 text-sm mt-1 flex items-center">
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 mr-1" viewBox="0 0 20 20" fill="currentColor">
                      <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                    </svg>
                    {validationErrors.endLocation}
                  </div>
                )}
              </div>
                    
                    {/* Starting point second */}
                    <div>
                      <label htmlFor="start-location" className="flex items-center gap-1.5 text-sm font-medium text-gray-700 mb-1.5">
                        <span className="inline-flex items-center justify-center bg-green-100 rounded-full p-1">
                          <svg width="14" height="14" viewBox="0 0 24 36" fill="none" xmlns="http://www.w3.org/2000/svg">
                            <path d="M12 0C5.383 0 0 5.383 0 12C0 20.383 12 36 12 36C12 36 24 20.383 24 12C24 5.383 18.617 0 12 0Z" fill="#008000"/>
                            <circle cx="12" cy="12" r="6" fill="white"/>
                          </svg>
                        </span>
                        Starting Point
                      </label>
                      <div className="relative rounded-md overflow-hidden border-2 border-green-100 shadow-sm">
                        <AddressAutocomplete
                          id="start-location"
                          label=""
                          placeholder="Enter city or address"
                          value={startLocation}
                          onChange={setStartLocation}
                          onSelectLocation={handleStartLocationSelect}
                          className="input-focus-animation border-0 bg-green-50/30 focus:bg-white transition-colors"
                          customIcon={
                            <svg width="16" height="16" viewBox="0 0 24 36" fill="none" xmlns="http://www.w3.org/2000/svg" className="scale-90">
                              <path d="M12 0C5.383 0 0 5.383 0 12C0 20.383 12 36 12 36C12 36 24 20.383 24 12C24 5.383 18.617 0 12 0Z" fill="#008000"/>
                              <circle cx="12" cy="12" r="6" fill="white"/>
                            </svg>
                          }
                        />
                      </div>
                      {validationErrors.startLocation && (
                        <div className="text-red-500 text-sm mt-1 flex items-center">
                          <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 mr-1" viewBox="0 0 20 20" fill="currentColor">
                            <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                          </svg>
                          {validationErrors.startLocation}
                        </div>
                      )}
                    </div>
                
                    {/* Optional departure date — used for hotel prices on the results */}
                    <div>
                      <label htmlFor="form-departure-date" className="block text-sm font-medium text-gray-700 mb-1.5">
                        Departure date <span className="font-normal text-gray-500">(optional, for hotel prices)</span>
                      </label>
                      <input
                        id="form-departure-date"
                        type="date"
                        min={todayISO || undefined}
                        value={departureDate}
                        onChange={(e) => setDepartureDate(e.target.value)}
                        className="w-full rounded-md border-2 border-gray-100 bg-white px-3 py-2 text-sm text-gray-900 focus:border-blue-400 focus:outline-none"
                      />
                    </div>

                {/* POI Controls */}
                    <div className="pt-1 sm:pt-2">
                      <label className="block text-sm font-medium text-gray-700 dark:text-gray-800 mb-1 sm:mb-2">
                        Show on map:
                      </label>
                <POIControlsBar 
                  activeLayers={activePOILayers}
                  onChange={handlePOILayerChange}
                  data-testid="route-poi-controls"
                />
                    </div>
            </div>
          </CardContent>
        </Card>
        
        {/* Vehicle & Fuel */}
              <Card className="bg-white border-none shadow-md rounded-xl mb-3 sm:mb-6 overflow-hidden hover:shadow-lg transition-all duration-300 card-animate-in" style={{ animationDelay: '100ms' }}>
                <CardContent className="p-4 sm:pt-6 sm:px-6">
                  <div className="flex items-start gap-2 mb-3 sm:mb-4">
                    <div className="bg-indigo-100 p-2 rounded-lg">
                      <Car className="h-5 w-5 text-indigo-600" />
                    </div>
                    <h3 className="text-lg sm:text-xl font-semibold text-gray-800">Vehicle & Fuel</h3>
            </div>
            
            <div>
              <RoadTripVehicleEfficiency onDataChange={handleVehicleEfficiencyChange} defaultPrices={defaultPrices} />
              {validationErrors.vehicleEfficiency && (
                      <div className="text-red-500 text-sm mt-2 flex items-center">
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 mr-1" viewBox="0 0 20 20" fill="currentColor">
                    <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                  </svg>
                  {validationErrors.vehicleEfficiency}
                </div>
              )}
            </div>
          </CardContent>
        </Card>
        
        {/* Additional Costs */}
              <Card className="bg-white border-none shadow-md rounded-xl mb-3 sm:mb-6 overflow-hidden hover:shadow-lg transition-all duration-300 card-animate-in" style={{ animationDelay: '200ms' }}>
                <CardContent className="p-4 sm:pt-6 sm:px-6">
                  <div className="flex items-start gap-2 mb-3 sm:mb-4">
                    <div className="bg-green-100 p-2 rounded-lg">
                      <DollarSign className="h-5 w-5 text-green-600" />
                    </div>
                    <h3 className="text-lg sm:text-xl font-semibold text-gray-800">Additional Costs</h3>
            </div>
            
            <RoadTripTollsInput value={tollCost} onChange={handleTollChange} />
          </CardContent>
        </Card>
            </div>
        
            {/* Calculate button - pushed to bottom with margin-top auto */}
            <div className="mt-auto pt-4">
        <Button 
                className="w-full py-4 sm:py-6 text-base sm:text-lg bg-gradient-to-r from-blue-600 to-indigo-700 hover:from-blue-700 hover:to-indigo-800 text-white transition-all shadow-md hover:shadow-lg hover:scale-[1.01] card-animate-in"
                style={{ animationDelay: '300ms' }}
          onClick={handleCalculate}
          disabled={status.loading}
        >
                {status.loading ? (
                  <div className="flex items-center justify-center">
                    <Loader2 className="h-5 w-5 mr-2 animate-spin" />
                    <span>Calculating...</span>
                  </div>
                ) : 'Calculate Trip Cost'}
        </Button>
        
        {/* Error message - Make it more noticeable */}
        {status.error && (
            <div className="sticky bottom-4 z-50 mt-4">
                  <Alert variant="destructive" className="bg-red-50 border-red-200 text-red-700 shadow-lg border animate-pulse">
                    <AlertDescription className="font-medium flex items-center text-base py-2">
                      <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 mr-2 flex-shrink-0 text-red-500" viewBox="0 0 20 20" fill="currentColor">
                  <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                </svg>
                {status.error}
              </AlertDescription>
            </Alert>
          </div>
        )}
            </div>
          </div>
        </div>
      )}
      
      {/* Tabbed container after calculation - matched to height of trip details */}
      {route && (
        <div className={`w-full ${showHotelMap ? '' : 'xl:w-1/3'} bg-white dark:bg-gray-50 ${showHotelMap ? 'min-h-0' : 'min-h-[1000px] xl:h-screen'} overflow-hidden flex flex-col`} ref={smallScreenPOIRef}>
          <div ref={resultsTopRef} className="scroll-mt-4" />
          {/* At-a-glance trip cost — the answer the user came for, always visible */}
          {costs && (
            <div className="mx-4 mt-4 rounded-lg border border-blue-100 bg-blue-50 px-4 py-3 flex flex-wrap items-center gap-x-6 gap-y-1" data-testid="trip-cost-strip">
              <div>
                <div className="text-xs uppercase tracking-wide text-blue-700 font-semibold">Trip cost</div>
                <div className="text-2xl font-bold text-gray-900">${costs.totalCost.toFixed(2)}</div>
              </div>
              <div className="text-sm text-gray-700">
                {vehicleEfficiency?.unitSystem === 'metric'
                  ? `${Math.round(costs.distanceKm).toLocaleString()} km`
                  : `${Math.round(costs.distanceMiles).toLocaleString()} mi`}
                {' · '}{formatDuration(costs.durationHours)} driving
                {overnightStops.length > 0 && ` · ${overnightStops.length} night${overnightStops.length > 1 ? 's' : ''} on the road`}
              </div>
              <div className="flex items-center gap-4 w-full sm:w-auto sm:ml-auto">
                <button
                  type="button"
                  onClick={() => setActiveTab(summaryTabIndex)}
                  className="text-sm font-medium text-blue-700 underline"
                >
                  Full cost breakdown
                </button>
                <button
                  type="button"
                  onClick={handleEditTrip}
                  className="ml-auto sm:ml-0 inline-flex items-center gap-1.5 rounded-md border border-blue-200 bg-white px-3 py-1.5 text-sm font-medium text-blue-700 hover:bg-blue-100"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                    <path d="M17.414 2.586a2 2 0 00-2.828 0L7 10.172V13h2.828l7.586-7.586a2 2 0 000-2.828z" />
                    <path fillRule="evenodd" d="M2 6a2 2 0 012-2h4a1 1 0 010 2H4v10h10v-4a1 1 0 112 0v4a2 2 0 01-2 2H4a2 2 0 01-2-2V6z" clipRule="evenodd" />
                  </svg>
                  Edit trip
                </button>
              </div>
            </div>
          )}

          {costs && (hotelOfferLink || rentalCars) && (
            <div className="mx-4 mt-2 grid gap-2 sm:grid-cols-2" data-testid="trip-offers">
              {hotelOfferLink && (
                <a
                  href={hotelOfferLink}
                  target="_blank"
                  rel="sponsored noopener"
                  className="flex items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 hover:bg-emerald-100 hover:border-emerald-400 transition"
                >
                  <span className="text-2xl" aria-hidden="true">🏨</span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-gray-900">
                      {firstStay?.key === 'destination'
                        ? `Hotels in ${firstStayPlace || 'your destination'}`
                        : `Night 1 hotel${firstStayPlace ? ` in ${firstStayPlace}` : ''}`}
                    </span>
                    <span className="block text-xs text-emerald-800">
                      {firstStay?.dates ? 'Check prices for your dates →' : 'Compare prices and free cancellation deals →'}
                    </span>
                  </span>
                </a>
              )}
              {rentalCars && (
                <a
                  href={`/go/rental-car?c=roadtrip_results&city=${encodeURIComponent(startLocation)}`}
                  target="_blank"
                  rel="sponsored nofollow noopener"
                  className="flex items-center gap-3 rounded-lg border border-blue-200 bg-white px-3 py-2.5 hover:bg-blue-50 hover:border-blue-400 transition"
                >
                  <span className="text-2xl" aria-hidden="true">🚗</span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-gray-900">
                      {longTrip ? 'Save the miles on your own car' : 'Rent a car for this trip'}
                    </span>
                    <span className="block text-xs text-blue-800">
                      Compare rental cars{startCity ? ` in ${startCity}` : ''} →
                    </span>
                  </span>
                </a>
              )}
              <p className="sm:col-span-2 text-[11px] text-gray-500">Partner links. We may earn a commission at no cost to you.</p>
            </div>
          )}

          {/* Show POI detail panel when a POI is selected */}
          {selectedPOI && (
            <div className="px-4 pt-4">
              <div className="flex items-center gap-2 mb-2 text-gray-800">
                <MapPin className="h-5 w-5 text-blue-600" />
                <h3 className="text-lg font-medium">Selected Point Details</h3>
              </div>
              <POIDetailPanel 
                poi={selectedPOI} 
                onClose={handleClosePOIPanel}
                onSetAsDestination={handleSetPOIAsDestination}
                isLoading={poiLoading}
                className="mb-4"
              />
            </div>
          )}
          
          {/* Tabbed navigation container */}
          <div className="flex-grow overflow-hidden">
            <TabsContainer
              hotelsList={
                <WhereToStayPanel
                  options={stayOptions}
                  selectedKey={selectedStay?.key || 'destination'}
                  onSelect={setSelectedStayKey}
                  departureDate={departureDate}
                  onDepartureDateChange={setDepartureDate}
                  destinationNights={destinationNights}
                  onDestinationNightsChange={setDestinationNights}
                  adults={adults}
                  onAdultsChange={setAdults}
                />
              }
              attractionsList={<AttractionsList attractions={attractions} onAttractionSelect={handleAttractionSelect} />}
              directions={
                route && route.segments && route.segments[0]?.steps ? (
                  <RoadTripDirections 
                    steps={route.segments[0].steps}
                    unitSystem={vehicleEfficiency?.unitSystem || 'imperial'} 
                  />
                ) : (
                  <div className="text-center p-6 text-gray-500">
                    <p>No detailed directions available for this route.</p>
                  </div>
                )
              }
              tripSummary={
                costs ? (
                  <RoadTripCosts 
                    costs={costs}
                    vehicleType={vehicleEfficiency?.type || 'gasoline'}
                    unitSystem={vehicleEfficiency?.unitSystem || 'imperial'}
                  />
                ) : (
                  <div className="text-center p-6 text-gray-500">
                    <p>Cost information not available.</p>
                  </div>
                )
              }
              activeTab={activeTab}
              onTabChange={setActiveTab}
              hasHotels={hasHotels}
              hasAttractions={hasAttractions}
              hasDirections={hasDirections}
            />
          </div>
        
          {/* Only show critical fallback warning */}
          {status.usingFallback && (
            <div className="p-4">
              <Alert className="bg-amber-50 border-amber-200 text-amber-800">
                <AlertDescription className="text-amber-800 flex items-center">
                  <Info className="h-4 w-4 mr-2 text-amber-600" />
                  Using estimated route. Distance and time are approximate.
                </AlertDescription>
              </Alert>
            </div>
          )}
          
          {/* Back to Edit button — only when the cost strip (which has a compact Edit button) isn't shown */}
          {!costs && (
          <div className={`p-4 border-t border-gray-200 ${selectedPOI ? 'pt-0.5' : ''}`}>
            <Button 
              className="w-full py-3 sm:py-5 bg-gradient-to-r from-blue-500 to-indigo-600 hover:from-blue-600 hover:to-indigo-700 text-white font-medium shadow-md hover:shadow-lg transition-all duration-300 hover:scale-[1.01] flex items-center justify-center gap-2"
              onClick={handleEditTrip}
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                <path d="M17.414 2.586a2 2 0 00-2.828 0L7 10.172V13h2.828l7.586-7.586a2 2 0 000-2.828z" />
                <path fillRule="evenodd" d="M2 6a2 2 0 012-2h4a1 1 0 010 2H4v10h10v-4a1 1 0 112 0v4a2 2 0 01-2 2H4a2 2 0 01-2-2V6z" clipRule="evenodd" />
              </svg>
              Edit Trip Details
            </Button>
            </div>
          )}
          </div>
        )}
      
      {/* Map container - preserving dimensions while allowing form to expand */}
      <div className={`w-full ${showHotelMap ? '' : 'xl:w-2/3'} h-[500px] sm:h-[550px] md:h-[600px] ${showHotelMap ? 'xl:h-[80vh]' : 'xl:h-screen'}`}>
        {showHotelMap && selectedStay ? (
          <Stay22Map
            lat={selectedStay.lat}
            lng={selectedStay.lng}
            address={selectedStay.address}
            status={selectedStay.mapStatus}
            destinationName={selectedStay.placeName || undefined}
            checkin={selectedStay.dates?.checkin}
            checkout={selectedStay.dates?.checkout}
            adults={adults}
            campaign={selectedStay.key === 'destination' ? 'roadtrip_map' : 'roadtrip_map_stop'}
          />
        ) : (
          <DynamicRoadTripMap
            startCoords={startCoords || undefined}
            endCoords={endCoords || undefined}
            routeGeometry={route?.routeGeometry}
            isFallbackRoute={status.usingFallback}
            startLocation={startLocation}
            endLocation={endLocation}
          activePOILayers={activePOILayers}
          onLayerChange={handlePOILayerChange}
          onSelectPOI={handlePOISelect}
          stayCheckin={stayOptions[stayOptions.length - 1]?.dates?.checkin}
          stayCheckout={stayOptions[stayOptions.length - 1]?.dates?.checkout}
          stayAdults={adults}
        />
        )}
      </div>
    </div>
    {costs && gasAlert && (
      <div className="px-4 py-8 bg-gray-50 border-t border-gray-200" data-testid="trip-gas-alert">
        <div className="max-w-3xl mx-auto">{gasAlert}</div>
      </div>
    )}
    </>
  )
}