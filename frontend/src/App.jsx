import React, { useEffect, useState } from 'react';
import {
  Calendar,
  MapPin,
  Ticket,
  Search,
  PlusCircle,
  Trash2,
  LogOut,
  ShieldCheck,
  Sparkles,
  XCircle,
  CheckCircle2,
  Users,
  Flame,
  ScrollText,
  BellPlus,
  Bell,
  User,
  Heart,
  Settings,
  HelpCircle,
  BarChart3,
  ArrowUpRight,
  Sun,
  Moon,
  Navigation,
  Smartphone,
  ChevronDown,
  X,
  Menu,
  Image as ImageIcon,
  Upload,
  Link2,
} from 'lucide-react';

// Use VITE_API_URL in production (e.g. Vercel) and default to local FastAPI during development
const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:8000';

// Curated fallback event posters keyed by category
const DEFAULT_POSTERS = {
  concert:
    'https://images.unsplash.com/photo-1501281668745-f7f57925c3b4?auto=format&fit=crop&w=900&q=80',
  conference:
    'https://images.unsplash.com/photo-1540575467063-178a50c2df87?auto=format&fit=crop&w=900&q=80',
  sports:
    'https://images.unsplash.com/photo-1461896836934-ffe607ba8211?auto=format&fit=crop&w=900&q=80',
  theatre:
    'https://images.unsplash.com/photo-1503095396549-807759245b35?auto=format&fit=crop&w=900&q=80',
};

const CITIES = ['All Cities', 'Pune', 'Mumbai', 'Bengaluru', 'Delhi NCR', 'Hyderabad'];

const FAQS = [
  {
    q: 'How does the Payment Checkout & Seat Refill Guardrail work?',
    a: 'When you click Book, Eventic temporarily locks your chosen seats for 5 minutes while you review your invoice. If you cancel or close the checkout popup without paying, your seats are immediately released back into live inventory.',
  },
  {
    q: 'What happens when an event is Sold Out?',
    a: 'You can join the FIFO Waitlist with one click. Whenever another attendee cancels a booking or releases a hold, the earliest user on the waitlist is automatically promoted and confirmed.',
  },
  {
    q: 'How is Dynamic Surge Pricing calculated?',
    a: 'When remaining capacity drops below 25%, a +15% High Demand tier applies; below 10%, a +30% Peak tier applies. Once your ticket is confirmed, your paid price is permanently locked on your pass.',
  },
  {
    q: 'How are event ticket prices structured?',
    a: 'All Eventic events are priced in Indian Rupees (₹) within the ₹500 to ₹3,000 range, with transparent surge tiers during high demand.',
  },
];

// Decode JWT payload safely for UI role & identity display
function parseJwt(token) {
  try {
    return JSON.parse(atob(token.split('.')[1]));
  } catch {
    return null;
  }
}

// Derive a unique storage key per authenticated account so notifications never leak across users
function getUserStorageKey(parsedUser) {
  if (!parsedUser) return 'guest';
  return String(parsedUser.sub || parsedUser.email || 'default_user').toLowerCase();
}

function loadUserNotifications(userKey) {
  try {
    const raw = localStorage.getItem(`eventic_notifications_${userKey}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Fallback to initial item when storage is unavailable
  }
  return [
    {
      id: `welcome-${userKey}`,
      title: 'Welcome to Eventic Live!',
      body: 'Your private account feed is ready.',
      time: 'Just now',
      unread: true,
    },
  ];
}

function saveUserNotifications(userKey, items) {
  try {
    localStorage.setItem(`eventic_notifications_${userKey}`, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

// Compute transparent scarcity surge pricing on the frontend matching domain tiers
function computeDynamicPricing(basePrice, seatsAvailable, initialSeats) {
  const numericBase = Number(basePrice) || 0;
  const baseline = initialSeats && initialSeats > 0 ? initialSeats : Math.max(seatsAvailable, 1);
  const ratio = seatsAvailable / baseline;

  if (seatsAvailable > 0 && ratio < 0.1) {
    return {
      unitPrice: Number((numericBase * 1.3).toFixed(2)),
      multiplier: 1.3,
      tier: 'peak',
      label: '+30% Peak Demand',
    };
  }
  if (seatsAvailable > 0 && ratio < 0.25) {
    return {
      unitPrice: Number((numericBase * 1.15).toFixed(2)),
      multiplier: 1.15,
      tier: 'high',
      label: '+15% High Demand',
    };
  }
  return {
    unitPrice: Number(numericBase.toFixed(2)),
    multiplier: 1.0,
    tier: 'standard',
    label: 'Standard Price',
  };
}

function formatCountdown(expiresAtIso, nowMs) {
  const diffSec = Math.max(0, Math.floor((new Date(expiresAtIso).getTime() - nowMs) / 1000));
  const mins = String(Math.floor(diffSec / 60)).padStart(2, '0');
  const secs = String(diffSec % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem('eventic_token') || '');
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem('eventic_token');
    return saved ? parseJwt(saved) : null;
  });

  // Theme state
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('eventic_theme') === 'dark');

  // Auth form state (password login & registration)
  const [authMode, setAuthMode] = useState('login');
  const [authForm, setAuthForm] = useState({ name: '', email: '', password: '' });

  // Navigation & location state
  const [activeTab, setActiveTab] = useState(() => {
    const saved = localStorage.getItem('eventic_token');
    const parsed = saved ? parseJwt(saved) : null;
    return parsed?.role === 'admin' ? 'admin' : 'events';
  });
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [selectedCity, setSelectedCity] = useState(() => localStorage.getItem('eventic_city') || 'Pune');
  const [detectingLocation, setDetectingLocation] = useState(false);
  const [cityPickerOpen, setCityPickerOpen] = useState(false);

  // Domain data state
  const [events, setEvents] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [wishlistIds, setWishlistIds] = useState([]);
  const [profile, setProfile] = useState({
    name: '',
    email: '',
    age: '',
    contact_no: '',
    location: 'Pune',
    interests: '',
  });

  // Strictly per-user private notifications keyed by authenticated account
  const activeUserKey = getUserStorageKey(user);
  const [notifications, setNotifications] = useState(() => loadUserNotifications(activeUserKey));

  // Admin state
  const [auditLogs, setAuditLogs] = useState([]);
  const [adminUsers, setAdminUsers] = useState([]);
  const [analytics, setAnalytics] = useState(null);

  // UI & feedback state
  const [loading, setLoading] = useState(false);
  const [actionId, setActionId] = useState(null);
  const [toast, setToast] = useState(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [openFaqIdx, setOpenFaqIdx] = useState(0);

  // Checkout payment popup & cancel seat-refill guardrail state
  const [checkoutModal, setCheckoutModal] = useState(null);
  const [confirmCancelPrompt, setConfirmCancelPrompt] = useState(false);

  // Search filters
  const [filters, setFilters] = useState({
    name: '',
    venue: '',
    category: '',
    min_price: '',
    max_price: '',
  });

  // Booking quantities per event id
  const [ticketCounts, setTicketCounts] = useState({});

  // Admin create event form state (image upload from device primarily + URL option)
  const [imageInputMode, setImageInputMode] = useState('upload');
  const [newEvent, setNewEvent] = useState({
    event_code: '',
    name: '',
    venue: '',
    city: 'Pune',
    category: 'concert',
    image_url: DEFAULT_POSTERS.concert,
    date_time: '',
    ticket_price: '500',
    seats_available: '50',
  });
  const [seatTopUps, setSeatTopUps] = useState({});

  useEffect(() => {
    localStorage.setItem('eventic_theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  useEffect(() => {
    localStorage.setItem('eventic_city', selectedCity);
  }, [selectedCity]);

  useEffect(() => {
    setNotifications(loadUserNotifications(activeUserKey));
  }, [activeUserKey]);

  useEffect(() => {
    if (token) {
      saveUserNotifications(activeUserKey, notifications);
    }
  }, [notifications, activeUserKey, token]);

  useEffect(() => {
    if (!checkoutModal) return undefined;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [checkoutModal]);

  const pushNotification = (title, body) => {
    setNotifications((prev) => {
      const next = [
        {
          id: `${Date.now()}-${Math.random()}`,
          title,
          body,
          time: new Date().toLocaleTimeString(),
          unread: true,
        },
        ...prev,
      ];
      saveUserNotifications(activeUserKey, next);
      return next;
    });
  };

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4200);
  };

  const authHeaders = token
    ? { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
    : { 'Content-Type': 'application/json' };

  // ==================== REAL-TIME LOCATION DETECTOR ====================
  const detectUserLocation = () => {
    if (!navigator.geolocation) {
      showToast('Geolocation not supported in this browser; select a city manually.', 'error');
      return;
    }
    setDetectingLocation(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const { latitude, longitude } = pos.coords;
          const res = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}`
          );
          const data = await res.json();
          const detectedCity =
            data?.address?.city ||
            data?.address?.town ||
            data?.address?.state_district ||
            'Pune';
          const matched = CITIES.find((c) => c.toLowerCase() === detectedCity.toLowerCase());
          const finalCity = matched || detectedCity;
          setSelectedCity(finalCity);
          showToast(`Location detected: ${finalCity}`);
        } catch {
          setSelectedCity('Pune');
          showToast('Defaulted to Pune');
        } finally {
          setDetectingLocation(false);
          setCityPickerOpen(false);
        }
      },
      () => {
        setDetectingLocation(false);
        showToast('Location permission denied — pick any city from the header', 'error');
      },
      { timeout: 6000 }
    );
  };

  // ==================== AUTHENTICATION ====================
  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      if (authMode === 'register') {
        const regRes = await fetch(`${API_BASE}/api/auth/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(authForm),
        });
        const regData = await regRes.json();
        if (!regRes.ok) throw new Error(regData.detail || 'Registration failed');
        showToast('Account created! Signing you in...');
      }

      const loginRes = await fetch(`${API_BASE}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: authForm.email, password: authForm.password }),
      });
      const loginData = await loginRes.json();
      if (!loginRes.ok) throw new Error(loginData.detail || 'Invalid credentials');

      localStorage.setItem('eventic_token', loginData.access_token);
      setToken(loginData.access_token);
      const parsed = parseJwt(loginData.access_token);
      setUser(parsed);
      setActiveTab(parsed?.role === 'admin' ? 'admin' : 'events');
      showToast('Welcome back to Eventic!');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('eventic_token');
    setToken('');
    setUser(null);
    setEvents([]);
    setBookings([]);
    setWishlistIds([]);
    setNotifications([]);
    setCheckoutModal(null);
    setConfirmCancelPrompt(false);
  };

  // Convert uploaded device image to a data URL so any image dimension fits seamlessly
  const handleImageFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('Please choose a valid image file', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setNewEvent((prev) => ({ ...prev, image_url: reader.result }));
        showToast('Device image loaded into event card frame');
      }
    };
    reader.readAsDataURL(file);
  };

  // ==================== DATA FETCHERS ====================
  const fetchEvents = async (useSearch = false) => {
    if (!token) return;
    setLoading(true);
    try {
      let url = `${API_BASE}/api/events`;
      if (useSearch) {
        const params = new URLSearchParams();
        Object.entries(filters).forEach(([k, v]) => {
          if (v !== '' && v !== null) params.append(k, v);
        });
        url = `${API_BASE}/api/events/search?${params.toString()}`;
      }
      const res = await fetch(url, { headers: authHeaders });
      if (res.status === 401) return handleLogout();
      const data = await res.json();
      const list = Array.isArray(data) ? data : [];

      // Admins only see events created by them
      const parsedCurrent = parseJwt(token);
      if (parsedCurrent?.role === 'admin') {
        const currentUserId = Number(parsedCurrent.sub);
        const owned = list.filter((ev) => {
          if (ev.created_by_user_id != null) {
            return Number(ev.created_by_user_id) === currentUserId;
          }
          return true;
        });
        setEvents(owned);
      } else {
        setEvents(list);
      }
    } catch {
      showToast('Failed to load events', 'error');
    } finally {
      setLoading(false);
    }
  };

  const fetchBookings = async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/api/bookings/me`, { headers: authHeaders });
      if (res.ok) {
        const data = await res.json();
        setBookings(Array.isArray(data) ? data : []);
      }
    } catch {
      showToast('Failed to load bookings', 'error');
    }
  };

  const fetchProfileAndWishlist = async () => {
    if (!token) return;
    try {
      const [profRes, wishRes] = await Promise.all([
        fetch(`${API_BASE}/api/users/me`, { headers: authHeaders }),
        fetch(`${API_BASE}/api/wishlist`, { headers: authHeaders }),
      ]);
      if (profRes.ok) {
        const p = await profRes.json();
        setProfile({
          name: p.name || '',
          email: p.email || '',
          age: p.age ?? '',
          contact_no: p.contact_no || '',
          location: p.location || 'Pune',
          interests: p.interests || '',
        });
      }
      if (wishRes.ok) {
        const w = await wishRes.json();
        setWishlistIds(Array.isArray(w.event_ids) ? w.event_ids : []);
      }
    } catch {
      // Ignore optional profile fetch errors in offline mock tests
    }
  };

  const fetchAdminData = async () => {
    if (!token) return;
    try {
      const [logsRes, usersRes, statsRes] = await Promise.all([
        fetch(`${API_BASE}/api/admin/audit-logs`, { headers: authHeaders }),
        fetch(`${API_BASE}/api/admin/users`, { headers: authHeaders }),
        fetch(`${API_BASE}/api/admin/analytics`, { headers: authHeaders }),
      ]);
      if (logsRes.ok) setAuditLogs(await logsRes.json());
      if (usersRes.ok) setAdminUsers(await usersRes.json());
      if (statsRes.ok) setAnalytics(await statsRes.json());
    } catch {
      showToast('Failed to refresh admin insights', 'error');
    }
  };

  useEffect(() => {
    if (!token) return;
    const parsed = parseJwt(token);
    fetchEvents(false);
    fetchProfileAndWishlist();
    if (parsed?.role === 'admin') {
      fetchAdminData();
    } else {
      fetchBookings();
    }
  }, [token]);

  // ==================== CHECKOUT PAYMENT SIMULATION & SEAT REFILL ====================
  const handleInitiateCheckout = async (ev) => {
    if (user?.role === 'admin') {
      showToast('Admin accounts cannot book tickets', 'error');
      return;
    }
    const tickets = Number(ticketCounts[ev.id] || 1);
    setActionId(`book-${ev.id}`);
    try {
      // Reserve seats temporarily via 5-minute TTL hold while user completes payment
      const res = await fetch(`${API_BASE}/api/events/${ev.id}/hold`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ tickets, ttl_minutes: 5 }),
      });
      const holdData = await res.json();
      if (!res.ok) throw new Error(holdData.detail || 'Could not hold seats for checkout');

      const pricing = computeDynamicPricing(ev.ticket_price, ev.seats_available, ev.initial_seats);
      const subtotal = Number((pricing.unitPrice * tickets).toFixed(2));
      const fee = Number((subtotal * 0.05).toFixed(2));
      const total = Number((subtotal + fee).toFixed(2));

      setConfirmCancelPrompt(false);
      setCheckoutModal({
        hold: holdData,
        event: ev,
        tickets,
        unitPrice: pricing.unitPrice,
        subtotal,
        fee,
        total,
      });
      fetchEvents(false);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setActionId(null);
    }
  };

  const handleConfirmPayment = async () => {
    if (!checkoutModal) return;
    setActionId('paying');
    try {
      const res = await fetch(`${API_BASE}/api/holds/${checkoutModal.hold.id}/confirm`, {
        method: 'POST',
        headers: authHeaders,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Payment confirmation failed');

      const msg = `Booked ${checkoutModal.tickets} ticket(s) for ₹${data.total_price}!`;
      showToast(msg);
      pushNotification(
        'Ticket Payment Confirmed',
        `${checkoutModal.event.name} (${checkoutModal.tickets} seat(s)) • Paid ₹${data.total_price}`
      );
      setCheckoutModal(null);
      setConfirmCancelPrompt(false);
      fetchEvents(false);
      fetchBookings();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setActionId(null);
    }
  };

  const handleAbandonAndRefillSeats = async () => {
    if (!checkoutModal) return;
    setActionId('releasing');
    try {
      const res = await fetch(`${API_BASE}/api/holds/${checkoutModal.hold.id}/release`, {
        method: 'POST',
        headers: authHeaders,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Could not release held seats');

      showToast(
        `Payment cancelled — ${checkoutModal.tickets} seat(s) automatically refilled into inventory.`
      );
      pushNotification(
        'Checkout Cancelled & Seats Refilled',
        `${checkoutModal.tickets} seat(s) for ${checkoutModal.event.name} were released back to inventory.`
      );
      setCheckoutModal(null);
      setConfirmCancelPrompt(false);
      fetchEvents(false);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setActionId(null);
    }
  };

  const handleJoinWaitlist = async (ev) => {
    if (user?.role === 'admin') return;
    const tickets = Number(ticketCounts[ev.id] || 1);
    setActionId(`waitlist-${ev.id}`);
    try {
      const res = await fetch(`${API_BASE}/api/events/${ev.id}/waitlist`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ tickets }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Could not join waitlist');
      showToast(`Joined FIFO waitlist (#${data.id}) for ${ev.name}!`);
      pushNotification(
        'Joined Sold-Out Waitlist',
        `Position #${data.id} for ${ev.name} (${tickets} ticket(s)). Auto-promotes if seats open.`
      );
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setActionId(null);
    }
  };

  const handleToggleWishlist = async (eventId) => {
    if (user?.role === 'admin') return;
    try {
      const res = await fetch(`${API_BASE}/api/wishlist/${eventId}`, {
        method: 'POST',
        headers: authHeaders,
      });
      if (res.ok) {
        const data = await res.json();
        setWishlistIds(Array.isArray(data.event_ids) ? data.event_ids : []);
        showToast('Updated Your Favourites');
      }
    } catch {
      showToast('Could not update favourites', 'error');
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    try {
      const payload = {
        name: profile.name,
        age: profile.age === '' ? null : Number(profile.age),
        contact_no: profile.contact_no || null,
        location: profile.location || 'Pune',
        interests: profile.interests || '',
      };
      const res = await fetch(`${API_BASE}/api/users/me`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error('Failed to save profile');
      if (profile.location) setSelectedCity(profile.location);
      showToast('Profile saved successfully!');
      pushNotification('Profile Updated', `Location set to ${payload.location}`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleCancelBooking = async (bookingId) => {
    setActionId(`cancel-${bookingId}`);
    try {
      const res = await fetch(`${API_BASE}/api/bookings/${bookingId}/cancel`, {
        method: 'POST',
        headers: authHeaders,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Cancel failed');
      showToast('Booking cancelled and seats restored.');
      pushNotification('Booking Cancelled', `Booking #${bookingId} cancelled and seats restored.`);
      fetchEvents(false);
      fetchBookings();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setActionId(null);
    }
  };

  // ==================== ADMIN ACTIONS ====================
  const handleCreateEvent = async (e) => {
    e.preventDefault();
    const numericPrice = Number(newEvent.ticket_price);
    if (numericPrice < 500 || numericPrice > 3000) {
      showToast('Ticket price must be between ₹500 and ₹3,000', 'error');
      return;
    }
    try {
      const payload = {
        ...newEvent,
        created_by_user_id: Number(user?.sub) || undefined,
        date_time: new Date(newEvent.date_time).toISOString(),
        ticket_price: numericPrice,
        seats_available: Number(newEvent.seats_available),
      };
      const res = await fetch(`${API_BASE}/api/events`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Failed to create event');
      showToast(`Published ${data.name}!`);
      pushNotification('Event Published', `${data.name} (${data.city}) is now live.`);
      setNewEvent({
        event_code: '',
        name: '',
        venue: '',
        city: 'Pune',
        category: 'concert',
        image_url: DEFAULT_POSTERS.concert,
        date_time: '',
        ticket_price: '500',
        seats_available: '50',
      });
      fetchEvents(false);
      fetchAdminData();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleAddSeats = async (eventId) => {
    const seats = Number(seatTopUps[eventId] || 10);
    try {
      const res = await fetch(`${API_BASE}/api/events/${eventId}/add-seats`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ seats }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Could not add seats');
      showToast(`Added ${seats} seats (Available: ${data.seats_available})`);
      pushNotification('Seats Added', `Added ${seats} seat(s) to event #${eventId}.`);
      fetchEvents(false);
      fetchAdminData();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleDeleteEvent = async (eventId) => {
    try {
      const res = await fetch(`${API_BASE}/api/events/${eventId}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      if (!res.ok) throw new Error('Delete failed');
      showToast('Event removed');
      pushNotification('Event Removed', `Deleted event #${eventId}.`);
      fetchEvents(false);
      fetchAdminData();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const surfaceBg = darkMode ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900';
  const cardBg = darkMode
    ? 'bg-slate-900/90 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200/90 text-slate-900';
  const inputBg = darkMode
    ? 'bg-slate-800/80 border-slate-700 text-slate-100 placeholder-slate-400'
    : 'bg-white border-slate-300 text-slate-900 placeholder-slate-400';

  // ==================== AUTH SCREEN ====================
  if (!token) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-950 via-rose-950 to-indigo-950 flex items-center justify-center p-4">
        {toast && (
          <div
            className={`fixed top-5 right-5 px-4 py-3 rounded-xl shadow-2xl text-white text-sm font-medium z-50 ${
              toast.type === 'error' ? 'bg-rose-600' : 'bg-emerald-600'
            }`}
          >
            {toast.message}
          </div>
        )}
        <div className="bg-white/95 backdrop-blur-xl w-full max-w-md rounded-3xl shadow-2xl p-8 border border-white/20">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2 text-rose-600 font-extrabold text-2xl tracking-tight">
              <Ticket className="w-7 h-7" />
              <span>Eventic</span>
            </div>
            <span className="text-[11px] font-semibold uppercase tracking-wider px-2.5 py-1 rounded-full bg-rose-50 text-rose-700">
              ₹500–₹3,000 Live
            </span>
          </div>
          <p className="text-slate-500 text-sm mb-6">
            Discover concerts, tech summits, sports & live theatre across India.
          </p>

          <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-xl mb-6">
            <button
              type="button"
              onClick={() => setAuthMode('login')}
              className={`py-2 rounded-lg text-xs font-bold transition ${
                authMode === 'login' ? 'bg-white shadow-sm text-rose-600' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => setAuthMode('register')}
              className={`py-2 rounded-lg text-xs font-bold transition ${
                authMode === 'register' ? 'bg-white shadow-sm text-rose-600' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Create Account
            </button>
          </div>

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            {authMode === 'register' && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Full Name</label>
                <input
                  required
                  type="text"
                  placeholder="Yash Patil"
                  value={authForm.name}
                  onChange={(e) => setAuthForm({ ...authForm, name: e.target.value })}
                  className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500 transition"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Email</label>
              <input
                required
                type="email"
                placeholder="you@example.com"
                value={authForm.email}
                onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })}
                className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500 transition"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Password</label>
              <input
                required
                type="password"
                placeholder="••••••••"
                value={authForm.password}
                onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
                className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500 transition"
              />
            </div>
            <button
              disabled={loading}
              type="submit"
              className="w-full bg-rose-600 hover:bg-rose-700 text-white font-semibold py-2.5 rounded-xl transition shadow-lg shadow-rose-600/25"
            >
              {loading ? 'Please wait...' : authMode === 'login' ? 'Sign In' : 'Register & Sign In'}
            </button>
          </form>

          {authMode === 'login' && (
            <div className="mt-6 pt-5 border-t border-slate-200">
              <p className="text-xs text-slate-400 text-center mb-2">Quick Fill Seeded Accounts</p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setAuthForm({ name: '', email: 'user@eventic.com', password: 'User123!' })}
                  className="text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 py-2 rounded-lg font-semibold transition"
                >
                  Demo User
                </button>
                <button
                  type="button"
                  onClick={() => setAuthForm({ name: '', email: 'admin@eventic.com', password: 'Admin123!' })}
                  className="text-xs bg-rose-50 hover:bg-rose-100 text-rose-700 py-2 rounded-lg font-semibold transition"
                >
                  Demo Admin
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  const unreadCount = notifications.filter((n) => n.unread).length;
  const isAdmin = user?.role === 'admin';

  // Location-suggested events rail for users
  const locationSuggestedEvents =
    selectedCity === 'All Cities'
      ? events.slice(0, 3)
      : events.filter((ev) => (ev.city || 'Pune').toLowerCase() === selectedCity.toLowerCase());

  const displayedEvents =
    activeTab === 'favourites' ? events.filter((ev) => wishlistIds.includes(ev.id)) : events;

  const userSidebarItems = [
    { id: 'events', label: 'Explore Events', icon: Sparkles },
    { id: 'notifications', label: 'Notifications', icon: Bell, badge: unreadCount },
    { id: 'profile', label: 'Your Profile', icon: User },
    { id: 'bookings', label: 'Your Booking History', icon: Ticket, badge: bookings.length },
    { id: 'favourites', label: 'Your Favourites', icon: Heart, badge: wishlistIds.length },
    { id: 'settings', label: 'Settings', icon: Settings },
    { id: 'help', label: 'Help & FAQs', icon: HelpCircle },
  ];

  // Admin Studio items placed cleanly on top for Admins
  const adminSidebarItems = [
    { id: 'admin', label: 'Admin Studio (My Events)', icon: ShieldCheck },
    { id: 'analytics', label: 'Analytics & Insights', icon: BarChart3 },
    { id: 'users_dir', label: 'Registered Users', icon: Users },
    { id: 'audit', label: 'Audit Logs', icon: ScrollText },
    { id: 'notifications', label: 'Admin Notifications', icon: Bell, badge: unreadCount },
  ];

  // Reusable Event Card with aspect-safe poster framing (handles 120x340, 340x120, 300x300 cleanly)
  const renderEventCard = (ev, highlighted = false) => {
    const baseline = ev.initial_seats || Math.max(ev.seats_available, 1);
    const fillPercent = Math.min(100, Math.max(0, Math.round((ev.seats_available / baseline) * 100)));
    const pricing = computeDynamicPricing(ev.ticket_price, ev.seats_available, ev.initial_seats);
    const isFav = wishlistIds.includes(ev.id);
    const poster = ev.image_url || DEFAULT_POSTERS[ev.category?.toLowerCase()] || DEFAULT_POSTERS.concert;

    return (
      <div
        key={`${highlighted ? 'loc-' : ''}${ev.id}`}
        className={`rounded-2xl shadow-sm border overflow-hidden flex flex-col justify-between hover:shadow-xl hover:-translate-y-0.5 transition-all duration-200 ${cardBg} ${
          highlighted ? 'ring-2 ring-rose-500/40' : ''
        }`}
      >
        <div>
          <div className="relative h-48 w-full overflow-hidden bg-slate-900 flex items-center justify-center">
            <img
              src={poster}
              alt={ev.name}
              className="w-full h-full object-cover object-center"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/20 to-transparent" />

            <div className="absolute top-3 left-3 flex items-center gap-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-rose-600 text-white shadow">
                {ev.category}
              </span>
              {ev.city && (
                <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-slate-950/75 text-white backdrop-blur-sm">
                  {ev.city}
                </span>
              )}
            </div>

            {!isAdmin && (
              <button
                type="button"
                onClick={() => handleToggleWishlist(ev.id)}
                aria-label="Toggle favourite"
                className={`absolute top-3 right-3 p-2 rounded-full backdrop-blur-md transition ${
                  isFav ? 'bg-rose-600 text-white' : 'bg-slate-950/60 text-white hover:bg-rose-600'
                }`}
              >
                <Heart className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
              </button>
            )}

            <div className="absolute bottom-3 left-3 right-3 flex items-end justify-between text-white">
              <h3 className="font-bold text-base leading-snug line-clamp-1">{ev.name}</h3>
              {pricing.tier !== 'standard' && ev.seats_available > 0 && (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-500 text-slate-950 shrink-0 ml-2">
                  <Flame className="w-3 h-3" />
                  {pricing.tier === 'peak' ? '+30% Peak' : '+15% Surge'}
                </span>
              )}
            </div>
          </div>

          <div className="p-5 pb-4">
            <div className="space-y-1.5 text-xs text-slate-500 dark:text-slate-400 mb-4">
              <p className="flex items-center gap-2">
                <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                <span className="truncate">{ev.venue}</span>
              </p>
              <p className="flex items-center gap-2">
                <Calendar className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                <span>{new Date(ev.date_time).toLocaleString()}</span>
              </p>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span
                  className={
                    ev.seats_available > 0 ? 'text-emerald-500 font-semibold' : 'text-rose-500 font-bold'
                  }
                >
                  {ev.seats_available > 0 ? `${ev.seats_available} seats left` : 'Sold Out'}
                </span>
                <span className="text-slate-400 font-mono">{fillPercent}% open</span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full ${
                    ev.seats_available === 0
                      ? 'bg-rose-500'
                      : fillPercent < 25
                      ? 'bg-amber-500'
                      : 'bg-emerald-500'
                  }`}
                  style={{ width: `${fillPercent}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        <div
          className={`px-5 py-3.5 border-t flex items-center justify-between gap-2 ${
            darkMode ? 'border-slate-800 bg-slate-900/60' : 'border-slate-100 bg-slate-50/70'
          }`}
        >
          <div>
            <span className="text-[10px] uppercase tracking-wider text-slate-400 block">Per Ticket</span>
            <div className="flex items-baseline gap-1.5">
              <span className="text-lg font-extrabold">₹{pricing.unitPrice}</span>
              {pricing.tier !== 'standard' && ev.seats_available > 0 && (
                <span className="text-xs line-through text-slate-400">₹{ev.ticket_price}</span>
              )}
            </div>
          </div>

          {isAdmin ? (
            <span className="text-xs font-semibold text-amber-500 bg-amber-500/10 px-3 py-1.5 rounded-xl">
              Admin View Only
            </span>
          ) : ev.seats_available > 0 ? (
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min="1"
                max={ev.seats_available}
                value={ticketCounts[ev.id] || 1}
                onChange={(e) => setTicketCounts({ ...ticketCounts, [ev.id]: e.target.value })}
                className={`w-14 border rounded-xl px-2 py-1.5 text-sm text-center font-semibold ${inputBg}`}
              />
              <button
                disabled={actionId === `book-${ev.id}`}
                onClick={() => handleInitiateCheckout(ev)}
                className="bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold px-4 py-2 rounded-xl shadow-sm transition inline-flex items-center gap-1"
              >
                <span>Book</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              disabled={actionId === `waitlist-${ev.id}`}
              onClick={() => handleJoinWaitlist(ev)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold shadow-sm transition"
            >
              <BellPlus className="w-3.5 h-3.5" />
              Join Waitlist
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className={`min-h-screen flex flex-col transition-colors duration-200 ${surfaceBg}`}>
      {toast && (
        <div
          className={`fixed top-5 right-5 px-4 py-3 rounded-xl shadow-2xl text-white text-sm font-medium z-50 ${
            toast.type === 'error' ? 'bg-rose-600' : 'bg-emerald-600'
          }`}
        >
          {toast.message}
        </div>
      )}

      {/* ==================== REAL-TIME PAYMENT INVOICE & SEAT REFILL GUARDRAIL MODAL ==================== */}
      {checkoutModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`w-full max-w-md rounded-3xl border shadow-2xl overflow-hidden ${cardBg}`}>
            <div className="px-6 py-4 bg-gradient-to-r from-rose-600 to-indigo-600 text-white flex items-center justify-between">
              <div>
                <p className="text-[11px] uppercase tracking-wider font-bold opacity-85">
                  Instant Checkout & Invoice
                </p>
                <h3 className="font-bold text-lg">{checkoutModal.event.name}</h3>
              </div>
              <button
                type="button"
                aria-label="Close checkout"
                onClick={() => setConfirmCancelPrompt(true)}
                className="p-1.5 rounded-full bg-white/15 hover:bg-white/25 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="flex items-center justify-between text-xs px-3.5 py-2.5 rounded-xl bg-amber-500/15 text-amber-500 font-semibold">
                <span>Seats Temporarily Locked</span>
                <span className="font-mono">
                  {formatCountdown(checkoutModal.hold.expires_at, nowMs)} left
                </span>
              </div>

              <div
                className={`rounded-2xl p-4 space-y-2 text-sm border ${
                  darkMode ? 'bg-slate-800/70 border-slate-700' : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="flex justify-between">
                  <span className="text-slate-400">
                    Tickets ({checkoutModal.tickets} × ₹{checkoutModal.unitPrice})
                  </span>
                  <span className="font-semibold">₹{checkoutModal.subtotal}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Platform & M-Ticket Fee (5%)</span>
                  <span className="font-semibold">₹{checkoutModal.fee}</span>
                </div>
                <div className="pt-2 border-t border-slate-300/30 flex justify-between text-base font-extrabold">
                  <span>Total Payable</span>
                  <span className="text-rose-600">₹{checkoutModal.total}</span>
                </div>
              </div>

              {confirmCancelPrompt ? (
                <div className="rounded-2xl bg-rose-500/10 border border-rose-500/40 p-4 space-y-3">
                  <p className="text-sm font-bold text-rose-600 dark:text-rose-400">
                    Are you cancelling?
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-300">
                    If you cancel without paying, your {checkoutModal.tickets} reserved seat(s) will be
                    immediately refilled into live inventory.
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={actionId === 'releasing'}
                      onClick={handleAbandonAndRefillSeats}
                      className="bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold py-2.5 rounded-xl"
                    >
                      Yes, Cancel & Refill
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmCancelPrompt(false)}
                      className="bg-slate-200 dark:bg-slate-700 text-xs font-bold py-2.5 rounded-xl"
                    >
                      No, Continue Pay
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={actionId === 'paying'}
                    onClick={handleConfirmPayment}
                    className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-3 rounded-xl shadow-lg shadow-emerald-600/25 transition"
                  >
                    {actionId === 'paying'
                      ? 'Processing Payment...'
                      : `Pay ₹${checkoutModal.total} & Confirm Tickets`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmCancelPrompt(true)}
                    className="w-full text-xs text-slate-400 hover:text-rose-500 py-1.5 font-semibold"
                  >
                    Cancel Payment
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== TOP HEADER WITH REAL-TIME LOCATION DETECTOR ==================== */}
      <header
        className={`sticky top-0 z-30 border-b backdrop-blur-md ${
          darkMode ? 'bg-slate-950/85 border-slate-800' : 'bg-white/90 border-slate-200'
        }`}
      >
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen((v) => !v)}
              className="lg:hidden p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Toggle sidebar"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-rose-600 font-extrabold text-xl tracking-tight">
              <Ticket className="w-6 h-6" />
              <span>Eventic</span>
            </div>

            {!isAdmin && (
              <div className="relative ml-2">
                <button
                  type="button"
                  onClick={() => setCityPickerOpen((o) => !o)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border transition ${
                    darkMode
                      ? 'bg-slate-900 border-slate-700 text-slate-200 hover:border-rose-500'
                      : 'bg-rose-50/70 border-rose-200 text-rose-700 hover:bg-rose-100/70'
                  }`}
                >
                  <MapPin className="w-3.5 h-3.5 text-rose-600" />
                  <span>{selectedCity}</span>
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>

                {cityPickerOpen && (
                  <div
                    className={`absolute left-0 mt-2 w-64 rounded-2xl border shadow-2xl p-3 z-40 space-y-2 ${cardBg}`}
                  >
                    <button
                      type="button"
                      onClick={detectUserLocation}
                      disabled={detectingLocation}
                      className="w-full flex items-center justify-center gap-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold py-2 px-3 rounded-xl transition"
                    >
                      <Navigation className="w-3.5 h-3.5" />
                      <span>{detectingLocation ? 'Detecting GPS...' : 'Detect My Location'}</span>
                    </button>
                    <div className="grid grid-cols-2 gap-1.5 pt-1">
                      {CITIES.map((city) => (
                        <button
                          key={city}
                          type="button"
                          onClick={() => {
                            setSelectedCity(city);
                            setCityPickerOpen(false);
                          }}
                          className={`text-left text-xs px-2.5 py-1.5 rounded-lg font-medium transition ${
                            selectedCity === city
                              ? 'bg-rose-600 text-white font-bold'
                              : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          {city}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <span
              className={`text-xs px-3 py-1.5 rounded-full font-medium hidden md:inline-flex items-center gap-1.5 ${
                darkMode ? 'bg-slate-900 text-slate-300' : 'bg-slate-100 text-slate-700'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              {user?.email} • <strong>{user?.role}</strong>
            </span>
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              className={`p-2 rounded-xl border transition ${
                darkMode
                  ? 'bg-slate-900 border-slate-800 text-amber-400 hover:bg-slate-800'
                  : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
              }`}
              title="Toggle Dark/Light Theme"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="text-slate-500 hover:text-rose-600 p-2 rounded-xl transition"
              title="Logout"
            >
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* ==================== LEFT SIDEBAR + CONTENT WORKSPACE ==================== */}
      <div className="max-w-7xl w-full mx-auto flex-1 flex gap-6 px-4 py-6">
        <aside
          className={`${
            mobileSidebarOpen ? 'fixed inset-y-16 left-0 z-40 w-64 p-4 shadow-2xl' : 'hidden'
          } lg:block lg:w-64 shrink-0`}
        >
          <div className={`rounded-2xl border p-4 space-y-6 sticky top-22 ${cardBg}`}>
            {isAdmin ? (
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-amber-500 px-3 mb-2">
                  Admin Studio
                </p>
                <div className="space-y-1">
                  {adminSidebarItems.map((item) => {
                    const Icon = item.icon;
                    const active = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setActiveTab(item.id);
                          setMobileSidebarOpen(false);
                          if (item.id === 'notifications') {
                            setNotifications((prev) => prev.map((n) => ({ ...n, unread: false })));
                          } else {
                            fetchAdminData();
                          }
                        }}
                        className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold transition ${
                          active
                            ? 'bg-amber-500 text-slate-950 shadow-sm'
                            : darkMode
                            ? 'text-slate-300 hover:bg-slate-800'
                            : 'text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <span className="flex items-center gap-2.5">
                          <Icon className="w-4 h-4" />
                          <span>{item.label}</span>
                        </span>
                        {item.badge > 0 && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-rose-500/20 text-rose-500">
                            {item.badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-3 mb-2">
                  My Account
                </p>
                <div className="space-y-1">
                  {userSidebarItems.map((item) => {
                    const Icon = item.icon;
                    const active = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setActiveTab(item.id);
                          setMobileSidebarOpen(false);
                          if (item.id === 'notifications') {
                            setNotifications((prev) => prev.map((n) => ({ ...n, unread: false })));
                          }
                        }}
                        className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold transition ${
                          active
                            ? 'bg-rose-600 text-white shadow-sm'
                            : darkMode
                            ? 'text-slate-300 hover:bg-slate-800'
                            : 'text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <span className="flex items-center gap-2.5">
                          <Icon className="w-4 h-4" />
                          <span>{item.label}</span>
                        </span>
                        {item.badge > 0 && (
                          <span
                            className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                              active ? 'bg-white/20 text-white' : 'bg-rose-500/15 text-rose-500'
                            }`}
                          >
                            {item.badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </aside>

        {/* Main Content Workspace */}
        <main className="flex-1 min-w-0">
          {/* USER: EXPLORE EVENTS & FAVOURITES */}
          {!isAdmin && (activeTab === 'events' || activeTab === 'favourites') && (
            <div className="space-y-8">
              {activeTab === 'events' && locationSuggestedEvents.length > 0 && (
                <section className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-[11px] font-bold uppercase tracking-wider text-rose-600">
                        Location-Wise Suggestions
                      </span>
                      <h2 className="text-xl font-extrabold tracking-tight">
                        Suggested Events in {selectedCity}
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={detectUserLocation}
                      className="text-xs font-bold text-rose-600 hover:underline inline-flex items-center gap-1"
                    >
                      <Navigation className="w-3.5 h-3.5" />
                      Refresh Location
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                    {locationSuggestedEvents.map((ev) => renderEventCard(ev, true))}
                  </div>
                </section>
              )}

              {activeTab === 'events' && (
                <div className={`p-5 rounded-2xl shadow-sm border ${cardBg}`}>
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-6 gap-3">
                    <input
                      type="text"
                      placeholder="Search event name..."
                      value={filters.name}
                      onChange={(e) => setFilters({ ...filters, name: e.target.value })}
                      className={`border rounded-xl px-3 py-2 text-sm ${inputBg}`}
                    />
                    <input
                      type="text"
                      placeholder="Venue..."
                      value={filters.venue}
                      onChange={(e) => setFilters({ ...filters, venue: e.target.value })}
                      className={`border rounded-xl px-3 py-2 text-sm ${inputBg}`}
                    />
                    <select
                      value={filters.category}
                      onChange={(e) => setFilters({ ...filters, category: e.target.value })}
                      className={`border rounded-xl px-3 py-2 text-sm ${inputBg}`}
                    >
                      <option value="">All Categories</option>
                      <option value="concert">Concert</option>
                      <option value="conference">Conference</option>
                      <option value="sports">Sports</option>
                      <option value="theatre">Theatre</option>
                    </select>
                    <input
                      type="number"
                      placeholder="Min Price (₹500)"
                      value={filters.min_price}
                      onChange={(e) => setFilters({ ...filters, min_price: e.target.value })}
                      className={`border rounded-xl px-3 py-2 text-sm ${inputBg}`}
                    />
                    <input
                      type="number"
                      placeholder="Max Price (₹3000)"
                      value={filters.max_price}
                      onChange={(e) => setFilters({ ...filters, max_price: e.target.value })}
                      className={`border rounded-xl px-3 py-2 text-sm ${inputBg}`}
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => fetchEvents(true)}
                        className="flex-1 bg-rose-600 hover:bg-rose-700 text-white rounded-xl px-3 py-2 text-sm font-semibold flex items-center justify-center gap-1"
                      >
                        <Search className="w-4 h-4" />
                        Filter
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setFilters({ name: '', venue: '', category: '', min_price: '', max_price: '' });
                          fetchEvents(false);
                        }}
                        className="px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        Reset
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <section className="space-y-4">
                <h2 className="text-xl font-extrabold tracking-tight">
                  {activeTab === 'favourites' ? 'Your Favourites' : 'All Upcoming Events'}
                </h2>
                {loading ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                    {[1, 2, 3].map((n) => (
                      <div key={n} className={`h-80 rounded-2xl border animate-pulse ${cardBg}`} />
                    ))}
                  </div>
                ) : displayedEvents.length === 0 ? (
                  <div className={`rounded-2xl p-12 text-center border ${cardBg}`}>
                    <p className="font-bold text-base mb-1">No events to display here</p>
                    <p className="text-xs text-slate-400">
                      {activeTab === 'favourites'
                        ? 'Tap the heart icon on any event poster to add it to Your Favourites.'
                        : 'Try resetting your filters to explore all upcoming events.'}
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                    {displayedEvents.map((ev) => renderEventCard(ev, false))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* PRIVATE PER-USER / PER-ADMIN NOTIFICATIONS */}
          {activeTab === 'notifications' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-extrabold">
                  {isAdmin ? 'Admin Notifications' : 'My Private Notifications'}
                </h2>
                <span className="text-xs font-mono text-slate-400">{user?.email}</span>
              </div>
              {notifications.map((n) => (
                <div key={n.id} className={`rounded-2xl border p-4 flex items-start justify-between ${cardBg}`}>
                  <div>
                    <p className="font-bold text-sm">{n.title}</p>
                    <p className="text-xs text-slate-400 mt-0.5">{n.body}</p>
                  </div>
                  <span className="text-[11px] font-mono text-slate-400">{n.time}</span>
                </div>
              ))}
            </div>
          )}

          {/* USER: PROFILE */}
          {!isAdmin && activeTab === 'profile' && (
            <div className={`max-w-xl rounded-2xl border p-6 shadow-sm ${cardBg}`}>
              <h2 className="text-xl font-extrabold mb-1">Your Profile</h2>
              <p className="text-xs text-slate-400 mb-6">
                Personalize your city recommendations and interest tags.
              </p>
              <form onSubmit={handleSaveProfile} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-400 mb-1">Full Name</label>
                  <input
                    type="text"
                    value={profile.name}
                    onChange={(e) => setProfile({ ...profile, name: e.target.value })}
                    className={`w-full border rounded-xl px-3.5 py-2 text-sm ${inputBg}`}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold uppercase text-slate-400 mb-1">Age</label>
                    <input
                      type="number"
                      min="10"
                      max="120"
                      value={profile.age}
                      onChange={(e) => setProfile({ ...profile, age: e.target.value })}
                      className={`w-full border rounded-xl px-3.5 py-2 text-sm ${inputBg}`}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold uppercase text-slate-400 mb-1">
                      Contact Number
                    </label>
                    <input
                      type="text"
                      placeholder="+91 98765 43210"
                      value={profile.contact_no}
                      onChange={(e) => setProfile({ ...profile, contact_no: e.target.value })}
                      className={`w-full border rounded-xl px-3.5 py-2 text-sm ${inputBg}`}
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-400 mb-1">Preferred City</label>
                  <input
                    type="text"
                    value={profile.location}
                    onChange={(e) => setProfile({ ...profile, location: e.target.value })}
                    className={`w-full border rounded-xl px-3.5 py-2 text-sm ${inputBg}`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-400 mb-1">Interests</label>
                  <input
                    type="text"
                    placeholder="concerts, tech, sports, theatre"
                    value={profile.interests}
                    onChange={(e) => setProfile({ ...profile, interests: e.target.value })}
                    className={`w-full border rounded-xl px-3.5 py-2 text-sm ${inputBg}`}
                  />
                </div>
                <button
                  type="submit"
                  className="bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold px-5 py-2.5 rounded-xl transition"
                >
                  Save Profile
                </button>
              </form>
            </div>
          )}

          {/* USER: BOOKING HISTORY */}
          {!isAdmin && activeTab === 'bookings' && (
            <div className="space-y-4">
              <h2 className="text-xl font-extrabold">Your Booking History & M-Tickets</h2>
              {bookings.length === 0 ? (
                <div className={`rounded-2xl p-12 text-center border ${cardBg}`}>
                  <p className="font-bold mb-1">No bookings yet</p>
                  <p className="text-xs text-slate-400">Book an event to receive your digital M-Ticket pass.</p>
                </div>
              ) : (
                bookings.map((bk) => (
                  <div
                    key={bk.id}
                    className={`rounded-2xl p-5 border shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${cardBg}`}
                  >
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <span
                          className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                            bk.status === 'confirmed'
                              ? 'bg-emerald-500/15 text-emerald-500'
                              : 'bg-rose-500/15 text-rose-500'
                          }`}
                        >
                          {bk.status.toUpperCase()}
                        </span>
                        <span className="text-xs font-mono text-slate-400">M-TICKET #{bk.id}</span>
                      </div>
                      <h3 className="font-bold text-lg">{bk.event?.name || `Event #${bk.event_id}`}</h3>
                      <p className="text-xs text-slate-400">
                        {bk.tickets} ticket(s) • Paid <strong>₹{bk.total_price}</strong> •{' '}
                        {new Date(bk.booked_at).toLocaleString()}
                      </p>
                    </div>
                    {bk.status === 'confirmed' && (
                      <button
                        type="button"
                        disabled={actionId === `cancel-${bk.id}`}
                        onClick={() => handleCancelBooking(bk.id)}
                        className="px-4 py-2 rounded-xl border border-rose-500/40 text-rose-500 hover:bg-rose-500/10 text-xs font-bold"
                      >
                        Cancel Booking
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {/* USER: SETTINGS */}
          {!isAdmin && activeTab === 'settings' && (
            <div className={`max-w-xl rounded-2xl border p-6 space-y-5 ${cardBg}`}>
              <h2 className="text-xl font-extrabold">Settings & Preferences</h2>
              <div className="flex items-center justify-between py-2 border-b border-slate-200/20">
                <div>
                  <p className="font-bold text-sm">Dark Mode Appearance</p>
                  <p className="text-xs text-slate-400">Switch between high-contrast dark & daylight UI</p>
                </div>
                <button
                  type="button"
                  onClick={() => setDarkMode((d) => !d)}
                  className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold"
                >
                  {darkMode ? 'Switch to Light' : 'Switch to Dark'}
                </button>
              </div>
              <div className="flex items-center justify-between py-2">
                <div>
                  <p className="font-bold text-sm">Default Discovery City</p>
                  <p className="text-xs text-slate-400">Currently set to {selectedCity}</p>
                </div>
                <select
                  value={selectedCity}
                  onChange={(e) => setSelectedCity(e.target.value)}
                  className={`border rounded-xl px-3 py-1.5 text-xs font-bold ${inputBg}`}
                >
                  {CITIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* USER: HELP & FAQS */}
          {!isAdmin && activeTab === 'help' && (
            <div className="max-w-2xl space-y-3">
              <h2 className="text-xl font-extrabold mb-2">Help & Frequently Asked Questions</h2>
              {FAQS.map((item, idx) => (
                <div key={item.q} className={`rounded-2xl border p-4 ${cardBg}`}>
                  <button
                    type="button"
                    onClick={() => setOpenFaqIdx(openFaqIdx === idx ? -1 : idx)}
                    className="w-full text-left font-bold text-sm flex items-center justify-between"
                  >
                    <span>{item.q}</span>
                    <span className="text-rose-500 text-lg leading-none">
                      {openFaqIdx === idx ? '−' : '+'}
                    </span>
                  </button>
                  {openFaqIdx === idx && (
                    <p className="text-xs text-slate-400 mt-2.5 leading-relaxed">{item.a}</p>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* ADMIN STUDIO: MY CREATED EVENTS & IMAGE UPLOAD */}
          {activeTab === 'admin' && isAdmin && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className={`p-6 rounded-2xl border shadow-sm h-fit ${cardBg}`}>
                <h2 className="font-bold text-lg mb-4 flex items-center gap-2">
                  <ImageIcon className="w-5 h-5 text-rose-500" />
                  Create Event & Poster
                </h2>
                <form onSubmit={handleCreateEvent} className="space-y-3">
                  <input
                    required
                    placeholder="Event Code (e.g. EVT-301)"
                    value={newEvent.event_code}
                    onChange={(e) => setNewEvent({ ...newEvent, event_code: e.target.value })}
                    className={`w-full border rounded-xl px-3 py-2 text-sm ${inputBg}`}
                  />
                  <input
                    required
                    placeholder="Event Name"
                    value={newEvent.name}
                    onChange={(e) => setNewEvent({ ...newEvent, name: e.target.value })}
                    className={`w-full border rounded-xl px-3 py-2 text-sm ${inputBg}`}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      required
                      placeholder="Venue"
                      value={newEvent.venue}
                      onChange={(e) => setNewEvent({ ...newEvent, venue: e.target.value })}
                      className={`w-full border rounded-xl px-3 py-2 text-sm ${inputBg}`}
                    />
                    <input
                      required
                      placeholder="City (e.g. Pune)"
                      value={newEvent.city}
                      onChange={(e) => setNewEvent({ ...newEvent, city: e.target.value })}
                      className={`w-full border rounded-xl px-3 py-2 text-sm ${inputBg}`}
                    />
                  </div>
                  <select
                    value={newEvent.category}
                    onChange={(e) =>
                      setNewEvent({
                        ...newEvent,
                        category: e.target.value,
                        image_url: DEFAULT_POSTERS[e.target.value] || newEvent.image_url,
                      })
                    }
                    className={`w-full border rounded-xl px-3 py-2 text-sm ${inputBg}`}
                  >
                    <option value="concert">Concert</option>
                    <option value="conference">Conference</option>
                    <option value="sports">Sports</option>
                    <option value="theatre">Theatre</option>
                  </select>

                  <div className="space-y-2 pt-1">
                    <div className="grid grid-cols-2 gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                      <button
                        type="button"
                        onClick={() => setImageInputMode('upload')}
                        className={`py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1 transition ${
                          imageInputMode === 'upload' ? 'bg-rose-600 text-white' : 'text-slate-500'
                        }`}
                      >
                        <Upload className="w-3.5 h-3.5" />
                        Device Upload
                      </button>
                      <button
                        type="button"
                        onClick={() => setImageInputMode('url')}
                        className={`py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1 transition ${
                          imageInputMode === 'url' ? 'bg-rose-600 text-white' : 'text-slate-500'
                        }`}
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        Image Link
                      </button>
                    </div>

                    {imageInputMode === 'upload' ? (
                      <label
                        className={`flex flex-col items-center justify-center border-2 border-dashed rounded-xl p-3 cursor-pointer text-xs text-center transition ${
                          darkMode
                            ? 'border-slate-700 hover:border-rose-500'
                            : 'border-slate-300 hover:border-rose-500'
                        }`}
                      >
                        <Upload className="w-4 h-4 text-rose-500 mb-1" />
                        <span className="font-semibold">Choose image from device</span>
                        <span className="text-[11px] text-slate-400">Any dimension auto-adjusts cleanly</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleImageFileChange}
                          className="hidden"
                        />
                      </label>
                    ) : (
                      <input
                        placeholder="Paste image URL (https://...)"
                        value={newEvent.image_url}
                        onChange={(e) => setNewEvent({ ...newEvent, image_url: e.target.value })}
                        className={`w-full border rounded-xl px-3 py-2 text-sm ${inputBg}`}
                      />
                    )}
                  </div>

                  <input
                    required
                    type="datetime-local"
                    value={newEvent.date_time}
                    onChange={(e) => setNewEvent({ ...newEvent, date_time: e.target.value })}
                    className={`w-full border rounded-xl px-3 py-2 text-sm ${inputBg}`}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      required
                      type="number"
                      step="1"
                      min="500"
                      max="3000"
                      placeholder="Price (₹500–₹3000)"
                      value={newEvent.ticket_price}
                      onChange={(e) => setNewEvent({ ...newEvent, ticket_price: e.target.value })}
                      className={`w-full border rounded-xl px-3 py-2 text-sm ${inputBg}`}
                    />
                    <input
                      required
                      type="number"
                      min="1"
                      placeholder="Seats"
                      value={newEvent.seats_available}
                      onChange={(e) => setNewEvent({ ...newEvent, seats_available: e.target.value })}
                      className={`w-full border rounded-xl px-3 py-2 text-sm ${inputBg}`}
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full bg-rose-600 hover:bg-rose-700 text-white font-semibold py-2.5 rounded-xl text-sm"
                  >
                    Publish Event
                  </button>
                </form>
              </div>

              <div className="lg:col-span-2 space-y-3">
                <h2 className="font-bold text-lg mb-2">Events Created By You ({events.length})</h2>
                {events.length === 0 ? (
                  <div className={`p-8 rounded-2xl border text-center text-sm text-slate-400 ${cardBg}`}>
                    No events created by your admin account yet. Publish one from the form on the left.
                  </div>
                ) : (
                  events.map((ev) => (
                    <div
                      key={ev.id}
                      className={`p-4 rounded-2xl border shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${cardBg}`}
                    >
                      <div className="flex items-center gap-3">
                        <img
                          src={ev.image_url || DEFAULT_POSTERS[ev.category] || DEFAULT_POSTERS.concert}
                          alt={ev.name}
                          className="w-16 h-12 rounded-xl object-cover object-center shrink-0"
                        />
                        <div>
                          <span className="text-[11px] font-mono text-slate-400">
                            {ev.event_code} • {ev.city}
                          </span>
                          <h3 className="font-bold text-sm">{ev.name}</h3>
                          <p className="text-xs text-slate-400">
                            ₹{ev.ticket_price} • <strong>{ev.seats_available}</strong> seats left
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min="1"
                          value={seatTopUps[ev.id] || 10}
                          onChange={(e) => setSeatTopUps({ ...seatTopUps, [ev.id]: e.target.value })}
                          className={`w-16 border rounded-xl px-2 py-1.5 text-sm text-center ${inputBg}`}
                        />
                        <button
                          type="button"
                          onClick={() => handleAddSeats(ev.id)}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1"
                        >
                          <PlusCircle className="w-3.5 h-3.5" />
                          Add Seats
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteEvent(ev.id)}
                          className="p-2 text-rose-500 hover:bg-rose-500/10 rounded-xl"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* ADMIN: VISUAL ANALYTICS & INSIGHTS */}
          {activeTab === 'analytics' && isAdmin && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-extrabold flex items-center gap-2">
                  <BarChart3 className="w-5 h-5 text-rose-500" />
                  Booking Insights & Revenue Analytics
                </h2>
                <button
                  type="button"
                  onClick={fetchAdminData}
                  className="text-xs bg-rose-500/15 text-rose-500 font-bold px-3.5 py-2 rounded-xl"
                >
                  Refresh Insights
                </button>
              </div>

              {analytics && (
                <>
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className={`p-5 rounded-2xl border ${cardBg}`}>
                      <p className="text-xs uppercase text-slate-400 font-bold">Total Revenue</p>
                      <p className="text-2xl font-extrabold text-emerald-500 mt-1">
                        ₹{analytics.total_revenue}
                      </p>
                    </div>
                    <div className={`p-5 rounded-2xl border ${cardBg}`}>
                      <p className="text-xs uppercase text-slate-400 font-bold">Tickets Sold</p>
                      <p className="text-2xl font-extrabold mt-1">{analytics.total_tickets_sold}</p>
                    </div>
                    <div className={`p-5 rounded-2xl border ${cardBg}`}>
                      <p className="text-xs uppercase text-slate-400 font-bold">Active Holds</p>
                      <p className="text-2xl font-extrabold text-amber-500 mt-1">{analytics.active_holds}</p>
                    </div>
                    <div className={`p-5 rounded-2xl border ${cardBg}`}>
                      <p className="text-xs uppercase text-slate-400 font-bold">Waitlist Queue</p>
                      <p className="text-2xl font-extrabold text-purple-500 mt-1">
                        {analytics.waitlist_waiting}
                      </p>
                    </div>
                  </div>

                  <div className={`p-6 rounded-2xl border space-y-4 ${cardBg}`}>
                    <h3 className="font-bold text-base">Revenue & Tickets by Category</h3>
                    {analytics.by_category.length === 0 ? (
                      <p className="text-xs text-slate-400">No confirmed bookings yet to chart.</p>
                    ) : (
                      analytics.by_category.map((cat) => {
                        const maxRev = Math.max(...analytics.by_category.map((c) => c.revenue), 1);
                        const pct = Math.max(8, Math.round((cat.revenue / maxRev) * 100));
                        return (
                          <div key={cat.category} className="space-y-1.5">
                            <div className="flex justify-between text-xs font-bold">
                              <span className="capitalize">{cat.category}</span>
                              <span>
                                ₹{cat.revenue} ({cat.tickets} tickets)
                              </span>
                            </div>
                            <div className="w-full h-3 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-rose-500 to-indigo-500"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* ADMIN: REGISTERED USERS DIRECTORY */}
          {activeTab === 'users_dir' && isAdmin && (
            <div className="space-y-4">
              <h2 className="text-xl font-extrabold">Registered Users Directory ({adminUsers.length})</h2>
              <div className={`rounded-2xl border overflow-x-auto shadow-sm ${cardBg}`}>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200/20 uppercase text-slate-400">
                    <tr>
                      <th className="px-4 py-3">Name</th>
                      <th className="px-4 py-3">Email</th>
                      <th className="px-4 py-3">Age</th>
                      <th className="px-4 py-3">Contact</th>
                      <th className="px-4 py-3">Location</th>
                      <th className="px-4 py-3">Interests</th>
                      <th className="px-4 py-3">Bookings</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/10">
                    {adminUsers.map((u) => (
                      <tr key={u.id}>
                        <td className="px-4 py-3 font-bold">{u.name}</td>
                        <td className="px-4 py-3">{u.email}</td>
                        <td className="px-4 py-3">{u.age ?? '—'}</td>
                        <td className="px-4 py-3">{u.contact_no || '—'}</td>
                        <td className="px-4 py-3">{u.location || 'Pune'}</td>
                        <td className="px-4 py-3">{u.interests || '—'}</td>
                        <td className="px-4 py-3 font-bold text-emerald-500">{u.bookings_count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ADMIN: AUDIT LOGS */}
          {activeTab === 'audit' && isAdmin && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-extrabold">Immutable Domain Audit Trail</h2>
                <button
                  type="button"
                  onClick={fetchAdminData}
                  className="text-xs bg-rose-500/15 text-rose-500 font-bold px-3.5 py-2 rounded-xl"
                >
                  Refresh Logs
                </button>
              </div>
              {auditLogs.length === 0 ? (
                <div className={`rounded-2xl p-10 text-center border text-slate-400 ${cardBg}`}>
                  No audit logs recorded yet.
                </div>
              ) : (
                <div className={`rounded-2xl border overflow-x-auto shadow-sm ${cardBg}`}>
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200/20 uppercase text-slate-400">
                      <tr>
                        <th className="px-4 py-3">Action</th>
                        <th className="px-4 py-3">Details</th>
                        <th className="px-4 py-3">Actor / Event</th>
                        <th className="px-4 py-3">Timestamp</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/10">
                      {auditLogs.map((log) => (
                        <tr key={log.id}>
                          <td className="px-4 py-3 font-mono font-bold text-rose-500">{log.action}</td>
                          <td className="px-4 py-3">{log.details}</td>
                          <td className="px-4 py-3 text-slate-400">
                            User #{log.actor_user_id} • Event #{log.event_id}
                          </td>
                          <td className="px-4 py-3 text-slate-400">
                            {new Date(log.created_at).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}