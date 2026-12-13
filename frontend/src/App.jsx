import React, { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  MapPin,
  Ticket,
  Search,
  Plus,
  Trash2,
  X,
  CheckCircle2,
  AlertCircle,
  Clock,
  Sparkles,
  LogOut,
  Users,
  Heart,
  Bell,
  User as UserIcon,
  History,
  Settings,
  HelpCircle,
  Menu,
  Compass,
  ShieldCheck,
  BarChart3,
  CreditCard,
  Lock,
  Navigation,
  Upload,
  Link2,
  Edit3,
} from 'lucide-react';

import { EventDialog, LogoutDialog } from './components/Dialogs';

const SeatView = lazy(() => import('./components/SeatView'));

const API_BASE = import.meta.env.VITE_API_URL || '';

const FEATURED_CITIES = ['Pune', 'Mumbai', 'Bengaluru', 'Delhi NCR', 'Hyderabad', 'Chennai'];

const DEFAULT_POSTERS = {
  concert:
    'https://images.unsplash.com/photo-1501281668745-f7f57925c3b4?auto=format&fit=crop&w=1200&q=80',
  conference:
    'https://images.unsplash.com/photo-1540575467063-178a50c2df87?auto=format&fit=crop&w=1200&q=80',
  sports:
    'https://images.unsplash.com/photo-1546519638-68e109498ffc?auto=format&fit=crop&w=1200&q=80',
  theatre:
    'https://images.unsplash.com/photo-1507676184212-d03ab07a01bf?auto=format&fit=crop&w=1200&q=80',
  workshop:
    'https://images.unsplash.com/photo-1515187029135-18ee286d815b?auto=format&fit=crop&w=1200&q=80',
};

function getEventPoster(ev) {
  if (ev?.image_url && ev.image_url.trim()) return ev.image_url.trim();
  const cat = (ev?.category || '').toLowerCase();
  if (cat.includes('concert') || cat.includes('music')) return DEFAULT_POSTERS.concert;
  if (cat.includes('sport') || cat.includes('cricket') || cat.includes('football')) return DEFAULT_POSTERS.sports;
  if (cat.includes('theatr') || cat.includes('comedy') || cat.includes('drama')) return DEFAULT_POSTERS.theatre;
  if (cat.includes('workshop') || cat.includes('design')) return DEFAULT_POSTERS.workshop;
  return DEFAULT_POSTERS.conference;
}

function formatINR(amount) {
  const num = Number(amount || 0);
  const formatted = Number.isInteger(num) ? num.toLocaleString('en-IN') : num.toFixed(2);
  return `₹${formatted}`;
}

function parseJwt(token) {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(base64));
  } catch {
    return null;
  }
}

function getUserNotificationKey(profile, claims) {
  const email = profile?.email || claims?.email;
  const sub = claims?.sub;
  if (email) return `eventic_notifications_email_${email.toLowerCase()}`;
  if (sub) return `eventic_notifications_sub_${sub}`;
  return null;
}

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem('eventic_token') || '');
  const [authMode, setAuthMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [age, setAge] = useState('');
  const [contactNo, setContactNo] = useState('');
  const [location, setLocation] = useState('Pune');
  const [interests, setInterests] = useState('Concerts, Tech, Sports');

  const [activeTab, setActiveTab] = useState('events');
  const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth >= 768);
  const [theme, setTheme] = useState(() => localStorage.getItem('eventic_theme') || 'default');

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('eventic_theme', theme);
  }, [theme]);

  // If another tab signs in or out, reload so this tab never shows the wrong account.
  useEffect(() => {
    const sync = (e) => e.key === 'eventic_token' && window.location.reload();
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  const [events, setEvents] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [profile, setProfile] = useState(null);
  const [wishlistIds, setWishlistIds] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [adminUsers, setAdminUsers] = useState([]);
  const [analyticsData, setAnalyticsData] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [notificationsKey, setNotificationsKey] = useState(null);

  const [selectedCity, setSelectedCity] = useState('Pune');
  const [detectingLoc, setDetectingLoc] = useState(false);

  const [keyword, setKeyword] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [venueFilter, setVenueFilter] = useState('');
  const [startDateFilter, setStartDateFilter] = useState('');
  const [endDateFilter, setEndDateFilter] = useState('');
  const [availableOnly, setAvailableOnly] = useState(false);
  const [sortBy, setSortBy] = useState('date_time');
  const [sortOrder, setSortOrder] = useState('asc');

  const [ticketCounts, setTicketCounts] = useState({});
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState(null);
  const [selectedTicketModal, setSelectedTicketModal] = useState(null);

  const [checkoutModal, setCheckoutModal] = useState(null);
  const [confirmCancelPrompt, setConfirmCancelPrompt] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState('UPI / GPay / PhonePe');
  const [processingPayment, setProcessingPayment] = useState(false);

  const [imageInputMode, setImageInputMode] = useState('upload');
  const [newEvent, setNewEvent] = useState({
    event_code: '',
    name: '',
    venue: '',
    city: 'Pune',
    category: 'concert',
    date_time: '',
    ticket_price: '1200',
    seats_available: '100',
    image_url: '',
  });

  const [editingEvent, setEditingEvent] = useState(null);
  const [editImageMode, setEditImageMode] = useState('upload');
  const [seatTopUps, setSeatTopUps] = useState({});

  const [profileForm, setProfileForm] = useState({
    name: '',
    age: '',
    contact_no: '',
    location: 'Pune',
    interests: '',
  });

  const claims = useMemo(() => (token ? parseJwt(token) : null), [token]);
  const isAdmin = claims?.role === 'admin';
  const [askLogout, setAskLogout] = useState(false);
  const [detail, setDetail] = useState(null);

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3800);
  };

  useEffect(() => {
    const key = getUserNotificationKey(profile, claims);
    setNotificationsKey(key);
    if (!key) {
      setNotifications([]);
      return;
    }
    try {
      const saved = JSON.parse(localStorage.getItem(key) || '[]');
      setNotifications(Array.isArray(saved) ? saved : []);
    } catch {
      setNotifications([]);
    }
  }, [profile, claims]);

  const pushNotification = (title, body, targetKey = notificationsKey) => {
    if (!targetKey) return;
    setNotifications((prev) => {
      const next = [
        { id: Date.now() + Math.random(), title, body, time: new Date().toLocaleTimeString(), read: false },
        ...prev,
      ];
      try {
        localStorage.setItem(targetKey, JSON.stringify(next));
      } catch {
        // ignore storage quota errors on large base64 data URLs
      }
      return next;
    });
  };

  const authHeaders = useMemo(
    () => ({
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    }),
    [token]
  );

  const detectCurrentLocation = () => {
    if (!navigator.geolocation) {
      showToast('Geolocation not supported in this browser; select a city pill.', 'error');
      return;
    }
    setDetectingLoc(true);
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
          setSelectedCity(detectedCity);
          setNewEvent((prev) => ({ ...prev, city: detectedCity }));
          showToast(`Location detected: ${detectedCity}`);
        } catch {
          setSelectedCity('Pune');
          showToast('Using Pune as default city');
        } finally {
          setDetectingLoc(false);
        }
      },
      () => {
        setDetectingLoc(false);
        showToast('Location permission denied — pick any city from the bar.', 'error');
      }
    );
  };

  const fetchEvents = async (customToken = token, overrides = {}) => {
    const activeToken = customToken || token;
    if (!activeToken) return;

    const kw = overrides.keyword !== undefined ? overrides.keyword : keyword;
    const cat = overrides.category !== undefined ? overrides.category : categoryFilter;
    const ven = overrides.venue !== undefined ? overrides.venue : venueFilter;
    const startD = overrides.startDate !== undefined ? overrides.startDate : startDateFilter;
    const endD = overrides.endDate !== undefined ? overrides.endDate : endDateFilter;
    const avail = overrides.availableOnly !== undefined ? overrides.availableOnly : availableOnly;
    const sBy = overrides.sortBy !== undefined ? overrides.sortBy : sortBy;
    const sOrd = overrides.sortOrder !== undefined ? overrides.sortOrder : sortOrder;

    const params = new URLSearchParams();
    if (kw.trim()) params.set('keyword', kw.trim());
    if (cat.trim()) params.set('category', cat.trim());
    if (ven.trim()) params.set('venue', ven.trim());
    if (startD) params.set('start_date', new Date(`${startD}T00:00:00`).toISOString());
    if (endD) params.set('end_date', new Date(`${endD}T23:59:59`).toISOString());
    if (avail) params.set('available_only', 'true');
    params.set('sort_by', sBy);
    params.set('sort_order', sOrd);

    const hasFilters = Boolean(
      kw.trim() || cat.trim() || ven.trim() || startD || endD || avail || sBy !== 'date_time' || sOrd !== 'asc'
    );
    const url = hasFilters
      ? `${API_BASE}/api/events/search?${params.toString()}`
      : `${API_BASE}/api/events`;

    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${activeToken}` },
    });
    if (res.status === 401) {
      handleLogout();
      return;
    }
    if (res.ok) {
      const data = await res.json();
      setEvents(data);
    }
  };

  const fetchMyBookings = async (customToken = token) => {
    const activeToken = customToken || token;
    if (!activeToken) return;
    const res = await fetch(`${API_BASE}/api/bookings/me`, {
      headers: { Authorization: `Bearer ${activeToken}` },
    });
    if (res.ok) {
      setBookings(await res.json());
    }
  };

  const fetchProfileAndWishlist = async (customToken = token) => {
    const activeToken = customToken || token;
    if (!activeToken) return;
    const [pRes, wRes] = await Promise.all([
      fetch(`${API_BASE}/api/users/me`, { headers: { Authorization: `Bearer ${activeToken}` } }),
      fetch(`${API_BASE}/api/wishlist`, { headers: { Authorization: `Bearer ${activeToken}` } }),
    ]);
    if (pRes.ok) {
      const pData = await pRes.json();
      setProfile(pData);
      setProfileForm({
        name: pData.name || '',
        age: pData.age ? String(pData.age) : '',
        contact_no: pData.contact_no || '',
        location: pData.location || 'Pune',
        interests: pData.interests || '',
      });
      if (pData.location) {
        setSelectedCity(pData.location);
      }
    }
    if (wRes.ok) {
      const wData = await wRes.json();
      setWishlistIds(wData.event_ids || []);
    }
  };

  const fetchAdminExtras = async (customToken = token) => {
    const activeToken = customToken || token;
    const decoded = activeToken ? parseJwt(activeToken) : null;
    if (!activeToken || decoded?.role !== 'admin') return;
    const [aRes, uRes, anRes] = await Promise.all([
      fetch(`${API_BASE}/api/admin/audit-logs`, { headers: { Authorization: `Bearer ${activeToken}` } }),
      fetch(`${API_BASE}/api/admin/users`, { headers: { Authorization: `Bearer ${activeToken}` } }),
      fetch(`${API_BASE}/api/admin/analytics`, { headers: { Authorization: `Bearer ${activeToken}` } }),
    ]);
    if (aRes.ok) setAuditLogs(await aRes.json());
    if (uRes.ok) setAdminUsers(await uRes.json());
    if (anRes.ok) setAnalyticsData(await anRes.json());
  };

  useEffect(() => {
    if (token) {
      const decoded = parseJwt(token);
      setActiveTab(decoded?.role === 'admin' ? 'admin' : 'events');
      fetchEvents(token);
      fetchMyBookings(token);
      fetchProfileAndWishlist(token);
      fetchAdminExtras(token);
    }
  }, [token]);

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const endpoint = authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const body =
        authMode === 'register'
          ? {
              email,
              password,
              name: name || email.split('@')[0],
              age: age ? Number(age) : null,
              contact_no: contactNo || null,
              location: location || 'Pune',
              interests: interests || '',
            }
          : { email, password };

      const res = await fetch(`${API_BASE}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        const message = Array.isArray(data.detail)
          ? data.detail.map((d) => `${d.loc?.at(-1)}: ${d.msg}`).join('. ')
          : data.detail;
        throw new Error(message || 'Authentication failed');
      }

      if (authMode === 'register') {
        setAuthMode('login');
        setPassword('');
        showToast('Account created. Sign in to continue.');
      } else {
        localStorage.setItem('eventic_token', data.access_token);
        setToken(data.access_token);
        const parsed = parseJwt(data.access_token);
        setActiveTab(parsed?.role === 'admin' ? 'admin' : 'events');
        showToast('Welcome back to Eventic!');
      }
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('eventic_token');
    setToken('');
    setProfile(null);
    setProfileForm({ name: '', age: '', contact_no: '', location: 'Pune', interests: '' });
    setWishlistIds([]);
    setAdminUsers([]);
    setAuditLogs([]);
    setAnalyticsData(null);
    setSelectedCity('Pune');
    setEmail('');
    setPassword('');
    setName('');
    setAge('');
    setContactNo('');
    setActiveTab('events');
    setEvents([]);
    setBookings([]);
    setNotifications([]);
    setNotificationsKey(null);
    setCheckoutModal(null);
    setConfirmCancelPrompt(false);
    setEditingEvent(null);
  };

  const openCheckoutWithHold = async (ev) => {
    if (isAdmin) {
      showToast('Admin accounts cannot book tickets. Switch to a User account to book.', 'error');
      return;
    }
    const qty = Number(ticketCounts[ev.id] || 1);
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/events/${ev.id}/hold`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ tickets: qty }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Unable to lock seats');

      const unitPrice = Number(ev.ticket_price);
      const total = Math.round(unitPrice * qty * 100) / 100;

      setConfirmCancelPrompt(false);
      setCheckoutModal({
        hold: data,
        event: ev,
        qty,
        unitPrice,
        total,
      });
      await fetchEvents();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const confirmCheckoutPayment = async () => {
    if (!checkoutModal) return;
    setProcessingPayment(true);
    try {
      const res = await fetch(`${API_BASE}/api/holds/${checkoutModal.hold.id}/confirm`, {
        method: 'POST',
        headers: authHeaders,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Payment confirmation failed');

      pushNotification(
        'Ticket Confirmed',
        `${checkoutModal.qty} × ${checkoutModal.event.name} (${formatINR(data.total_price)}) via ${paymentMethod}`
      );
      showToast(`Booked ${checkoutModal.qty} ticket(s) for ${formatINR(data.total_price)}!`);
      setCheckoutModal(null);
      setConfirmCancelPrompt(false);
      await Promise.all([fetchEvents(), fetchMyBookings(), fetchAdminExtras()]);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setProcessingPayment(false);
    }
  };

  const releaseHoldAndCloseCheckout = async () => {
    if (!checkoutModal) return;
    setProcessingPayment(true);
    try {
      await fetch(`${API_BASE}/api/holds/${checkoutModal.hold.id}/release`, {
        method: 'POST',
        headers: authHeaders,
      });
      pushNotification(
        'Payment Cancelled — Seats Refilled',
        `Hold released for ${checkoutModal.event.name}; ${checkoutModal.qty} seat(s) returned to pool.`
      );
      showToast('Payment cancelled — held seats immediately refilled!');
      setCheckoutModal(null);
      setConfirmCancelPrompt(false);
      await fetchEvents();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setProcessingPayment(false);
    }
  };

  const handleJoinWaitlist = async (eventId) => {
    if (isAdmin) {
      showToast('Admin accounts cannot join waitlists.', 'error');
      return;
    }
    const qty = Number(ticketCounts[eventId] || 1);
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/events/${eventId}/waitlist`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ tickets: qty }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Could not join waitlist');
      pushNotification('Joined Waitlist', `Queued for ${qty} ticket(s) (Position #${data.id})`);
      showToast(`Added to FIFO waitlist (#${data.id})!`);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleCancelBooking = async (bookingId) => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/bookings/${bookingId}/cancel`, {
        method: 'POST',
        headers: authHeaders,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Cancel failed');
      pushNotification('Booking Cancelled', `Booking #${bookingId} cancelled & seats restored.`);
      showToast(`Booking #${bookingId} cancelled and seats restored!`);
      await Promise.all([fetchEvents(), fetchMyBookings(), fetchAdminExtras()]);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleWishlist = async (eventId) => {
    if (isAdmin) {
      showToast('Favourites are available for attendee accounts.', 'error');
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/api/wishlist/${eventId}`, {
        method: 'POST',
        headers: authHeaders,
      });
      if (res.ok) {
        const data = await res.json();
        setWishlistIds(data.event_ids || []);
        showToast('Updated Your Favourites');
      } else if (res.status === 401) {
        handleLogout();
        showToast('Session expired. Please sign in again.', 'error');
      } else {
        const data = await res.json().catch(() => ({}));
        showToast(data.detail || 'Failed to update favourites', 'error');
      }
    } catch {
      showToast('Failed to update favourites', 'error');
    }
  };

  const handleFileUpload = (e, target = 'create') => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('Please select a valid image file (PNG, JPG, WebP).', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        if (target === 'edit') {
          setEditingEvent((prev) => (prev ? { ...prev, image_url: reader.result } : null));
        } else {
          setNewEvent((prev) => ({ ...prev, image_url: reader.result }));
        }
        showToast('Image loaded from device!');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCreateEvent = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const priceVal = Number(newEvent.ticket_price);
      if (!(priceVal > 0)) {
        throw new Error('Ticket price must be more than 0');
      }
      const isoDate = new Date(newEvent.date_time).toISOString();
      const res = await fetch(`${API_BASE}/api/events`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          ...newEvent,
          city: newEvent.city || selectedCity || 'Pune',
          date_time: isoDate,
          ticket_price: priceVal,
          seats_available: Number(newEvent.seats_available),
          image_url: newEvent.image_url?.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Failed to create event');
      pushNotification('Event Published', `Published "${data.name}" in ${data.city || 'Pune'} at ${formatINR(data.ticket_price)}`);
      showToast(`Event "${data.name}" created!`);
      setNewEvent({
        event_code: '',
        name: '',
        venue: '',
        city: selectedCity || 'Pune',
        category: 'concert',
        date_time: '',
        ticket_price: '1200',
        seats_available: '100',
        image_url: '',
      });
      await Promise.all([fetchEvents(), fetchAdminExtras()]);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const openEditEventModal = (ev) => {
    const dt = new Date(ev.date_time);
    const localIso = Number.isNaN(dt.getTime())
      ? ''
      : new Date(dt.getTime() - dt.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    setEditImageMode(ev.image_url?.startsWith('data:') ? 'upload' : 'link');
    setEditingEvent({
      description: ev.description || '',
      id: ev.id,
      event_code: ev.event_code,
      name: ev.name,
      venue: ev.venue,
      city: ev.city || 'Pune',
      category: ev.category,
      date_time: localIso,
      ticket_price: String(ev.ticket_price),
      seats_available: String(ev.seats_available),
      image_url: ev.image_url || '',
    });
  };

  const handleSaveEditedEvent = async (e) => {
    e.preventDefault();
    if (!editingEvent) return;
    setLoading(true);
    try {
      const priceVal = Number(editingEvent.ticket_price);
      const body = {
        event_code: editingEvent.event_code,
        name: editingEvent.name,
        venue: editingEvent.venue,
        city: editingEvent.city,
        category: editingEvent.category,
        ticket_price: priceVal,
        seats_available: Number(editingEvent.seats_available),
        image_url: editingEvent.image_url?.trim() || null,
        description: editingEvent.description || '',
      };
      if (editingEvent.date_time) {
        body.date_time = new Date(editingEvent.date_time).toISOString();
      }
      const res = await fetch(`${API_BASE}/api/events/${editingEvent.id}`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Failed to update event');
      pushNotification('Event Updated', `Updated "${data.name}" (${data.event_code})`);
      showToast(`Updated "${data.name}"!`);
      setEditingEvent(null);
      await Promise.all([fetchEvents(), fetchAdminExtras()]);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleAddSeats = async (eventId) => {
    const addCount = Number(seatTopUps[eventId] || 10);
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/events/${eventId}/add-seats`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ additional_seats: addCount }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Failed to add seats');
      pushNotification('Seat Pool Expanded', `Added +${addCount} seats to event #${eventId}`);
      showToast(`Added +${addCount} seats!`);
      await Promise.all([fetchEvents(), fetchAdminExtras()]);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteEvent = async (eventId) => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/events/${eventId}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || 'Delete failed');
      }
      pushNotification('Event Removed', `Deleted event #${eventId}`);
      showToast('Event deleted');
      await Promise.all([fetchEvents(), fetchAdminExtras()]);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/users/me`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({
          name: profileForm.name,
          age: profileForm.age ? Number(profileForm.age) : null,
          contact_no: profileForm.contact_no || null,
          location: profileForm.location || 'Pune',
          interests: profileForm.interests || '',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Profile update failed');
      setProfile(data);
      if (data.location) setSelectedCity(data.location);
      pushNotification('Profile Saved', `Updated profile details for ${data.name}`);
      showToast('Profile saved!');
      if (isAdmin) await fetchAdminExtras();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const eventMap = useMemo(() => {
    const map = {};
    for (const ev of events) map[ev.id] = ev;
    return map;
  }, [events]);

  const recommendedInCity = useMemo(() => {
    const cityLower = (selectedCity || '').toLowerCase();
    const matches = events.filter((ev) => (ev.city || '').toLowerCase().includes(cityLower));
    return matches.length > 0 ? matches : events.slice(0, 3);
  }, [events, selectedCity]);

  const favouriteEvents = useMemo(
    () => events.filter((ev) => wishlistIds.includes(ev.id)),
    [events, wishlistIds]
  );

  const unreadCount = notifications.filter((n) => !n.read).length;

  if (!token) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-rose-950 via-slate-950 to-slate-900 text-white flex flex-col lg:flex-row items-center justify-center gap-6 p-4">
        {toast && (
          <div
            className={`fixed top-5 right-5 z-50 flex items-center gap-2 px-4 py-3 rounded-xl shadow-xl text-sm font-medium ${
              toast.type === 'error' ? 'bg-red-600 text-white' : 'bg-emerald-600 text-white'
            }`}
          >
            {toast.type === 'error' ? <AlertCircle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
            <span>{toast.message}</span>
          </div>
        )}

        <div className="w-full max-w-2xl">
          <Suspense fallback={<div className="h-80 lg:h-[30rem]" />}><SeatView tour /></Suspense>
        </div>
        <div className="w-full max-w-md bg-slate-900/90 border border-slate-800 rounded-2xl p-8 shadow-2xl backdrop-blur">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-11 h-11 rounded-xl bg-rose-600 flex items-center justify-center shadow-lg shadow-rose-600/30">
              <Ticket className="w-6 h-6 text-white" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Eventic</h1>
              <p className="text-xs text-slate-400">Discover concerts, tech summits, sports &amp; live theatre</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 bg-slate-950 p-1 rounded-xl mb-6 border border-slate-800">
            <button
              type="button"
              onClick={() => setAuthMode('login')}
              className={`py-2 rounded-lg text-sm font-semibold transition ${
                authMode === 'login' ? 'bg-rose-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => setAuthMode('register')}
              className={`py-2 rounded-lg text-sm font-semibold transition ${
                authMode === 'register' ? 'bg-rose-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Create Account
            </button>
          </div>

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            {authMode === 'register' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Yash Patil"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm focus:outline-none focus:border-rose-500"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Age</label>
                    <input
                      type="number"
                      min="1"
                      max="120"
                      value={age}
                      onChange={(e) => setAge(e.target.value)}
                      placeholder="21"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm focus:outline-none focus:border-rose-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Contact No.</label>
                    <input
                      type="text"
                      value={contactNo}
                      onChange={(e) => setContactNo(e.target.value)}
                      placeholder="+91 98765 43210"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm focus:outline-none focus:border-rose-500"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">City / Location</label>
                    <input
                      type="text"
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                      placeholder="Pune"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm focus:outline-none focus:border-rose-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Interests</label>
                    <input
                      type="text"
                      value={interests}
                      onChange={(e) => setInterests(e.target.value)}
                      placeholder="Music, Tech"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm focus:outline-none focus:border-rose-500"
                    />
                  </div>
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="user@eventic.com"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm focus:outline-none focus:border-rose-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                minLength={authMode === 'register' ? 8 : undefined}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm focus:outline-none focus:border-rose-500"
              />
              {authMode === 'register' && (
                <p className={`mt-1 text-xs ${password.length >= 8 ? 'text-emerald-400' : 'text-slate-400'}`}>
                  Password must be at least 8 characters.
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 font-semibold text-sm transition disabled:opacity-50"
            >
              {loading ? 'Please wait...' : authMode === 'register' ? 'Create Account' : 'Sign In'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const navItems = isAdmin
    ? [
        { id: 'admin', label: 'Admin Studio', icon: ShieldCheck, badge: null },
        { id: 'events', label: 'My Created Events', icon: Compass, badge: null },
        { id: 'notifications', label: 'Notifications', icon: Bell, badge: unreadCount || null },
        { id: 'profile', label: 'Admin Profile', icon: UserIcon, badge: null },
        { id: 'settings', label: 'Settings', icon: Settings, badge: null },
        { id: 'help', label: 'Help & FAQs', icon: HelpCircle, badge: null },
      ]
    : [
        { id: 'events', label: 'Explore Events', icon: Compass, badge: null },
        { id: 'notifications', label: 'Notifications', icon: Bell, badge: unreadCount || null },
        { id: 'profile', label: 'Your Profile', icon: UserIcon, badge: null },
        { id: 'bookings', label: 'Your Booking History', icon: History, badge: bookings.length || null },
        { id: 'favourites', label: 'Your Favourites', icon: Heart, badge: favouriteEvents.length || null },
        { id: 'settings', label: 'Settings', icon: Settings, badge: null },
        { id: 'help', label: 'Help & FAQs', icon: HelpCircle, badge: null },
      ];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-2 px-4 py-3 rounded-xl shadow-2xl text-sm font-medium ${
            toast.type === 'error' ? 'bg-red-600 text-white' : 'bg-emerald-600 text-white'
          }`}
        >
          {toast.type === 'error' ? <AlertCircle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 bg-slate-900/95 backdrop-blur border-b border-slate-800 px-4 py-3">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen((s) => !s)}
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200"
              title="Toggle Navigation Sidebar"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-rose-600 flex items-center justify-center">
                <Ticket className="w-5 h-5 text-white" />
              </div>
              <div>
                <span className="font-bold text-lg tracking-tight">Eventic</span>
                <span className="ml-2 text-[11px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/30 uppercase font-semibold">
                  {isAdmin ? 'Admin' : 'Member'}
                </span>
              </div>
            </div>
          </div>

          {/* Real-Time Location Selector */}
          <div className="flex items-center gap-2 bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5">
            <MapPin className="w-4 h-4 text-rose-400" />
            <select
              aria-label="Select City"
              value={selectedCity}
              onChange={(e) => {
                setSelectedCity(e.target.value);
                setNewEvent((prev) => ({ ...prev, city: e.target.value }));
              }}
              className="bg-transparent text-xs font-semibold text-white focus:outline-none"
            >
              {FEATURED_CITIES.map((c) => (
                <option key={c} value={c} className="bg-slate-900 text-white">
                  {c}
                </option>
              ))}
              {!FEATURED_CITIES.includes(selectedCity) && (
                <option value={selectedCity} className="bg-slate-900 text-white">
                  {selectedCity}
                </option>
              )}
            </select>
            <button
              type="button"
              onClick={detectCurrentLocation}
              disabled={detectingLoc}
              className="flex items-center gap-1 text-[11px] px-2 py-1 rounded-lg bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 font-medium"
              title="Detect my current location"
            >
              <Navigation className="w-3 h-3" />
              {detectingLoc ? 'Locating...' : 'Auto-Detect'}
            </button>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden md:block text-right">
              <p className="text-xs font-semibold text-white">{profile?.name || claims?.email}</p>
              <p className="text-[11px] text-slate-400">{selectedCity}</p>
            </div>
            <button
              type="button"
              onClick={() => setAskLogout(true)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-rose-600 text-xs font-medium transition"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>

        {/* Curated City Rail */}
        <div className="max-w-[1440px] mx-auto mt-2.5 pt-2 border-t border-slate-800/70 flex items-center gap-2 overflow-x-auto pb-0.5">
          <span className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold shrink-0 mr-1">
            Popular Cities:
          </span>
          {FEATURED_CITIES.map((city) => (
            <button
              key={city}
              type="button"
              onClick={() => {
                setSelectedCity(city);
                setNewEvent((prev) => ({ ...prev, city }));
              }}
              className={`px-3 py-1 rounded-full text-xs font-medium shrink-0 transition ${
                selectedCity.toLowerCase() === city.toLowerCase()
                  ? 'bg-rose-600 text-white'
                  : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
              }`}
            >
              {city}
            </button>
          ))}
        </div>
      </header>

      {/* Main Shell: Left Sidebar + Content Canvas */}
      <div className="max-w-[1440px] w-full mx-auto flex-1 flex flex-col md:flex-row gap-6 px-4 py-6">
        {sidebarOpen && (
          <aside className="w-full md:w-64 shrink-0 space-y-2">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-1 md:sticky md:top-28">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-3 mb-2">
                {isAdmin ? 'Admin Console' : 'Your Account'}
              </p>
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                      active
                        ? 'bg-rose-600 text-white shadow-lg shadow-rose-600/20'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4" />
                      {item.label}
                    </span>
                    {item.badge ? (
                      <span
                        className={`text-[11px] px-2 py-0.5 rounded-full font-bold ${
                          active ? 'bg-white/20 text-white' : 'bg-slate-800 text-rose-300'
                        }`}
                      >
                        {item.badge}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </aside>
        )}

        <main className="flex-1 min-w-0 space-y-6">
          {/* EVENTS CATALOG TAB */}
          {activeTab === 'events' && (
            <>
              {/* Recommended in City Banner */}
              <section className="bg-gradient-to-r from-rose-950/70 via-slate-900 to-slate-900 border border-rose-500/20 rounded-2xl p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-5 h-5 text-rose-400" />
                    <h2 className="text-lg font-bold">
                      {isAdmin ? `Your Published Events (${selectedCity})` : `Recommended in ${selectedCity}`}
                    </h2>
                  </div>
                  <span className="text-xs text-slate-300 bg-slate-950/70 px-3 py-1 rounded-full border border-slate-800">
                    {recommendedInCity.length} featured {isAdmin ? 'created events' : 'picks'}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {recommendedInCity.slice(0, 3).map((ev) => (
                    <div
                      key={`rec-${ev.id}`}
                      className="bg-slate-950/80 border border-slate-800 rounded-xl overflow-hidden flex flex-col"
                    >
                      <div className="h-32 w-full bg-slate-900 overflow-hidden">
                        <img
                          src={getEventPoster(ev)}
                          alt={ev.name}
                          className="w-full h-full object-cover object-center"
                        />
                      </div>
                      <div className="p-3.5 flex-1 flex flex-col justify-between gap-2">
                        <div>
                          <div className="flex items-center justify-between text-[11px] text-rose-300 font-semibold uppercase">
                            <span>{ev.category}</span>
                            <span>{ev.city || selectedCity}</span>
                          </div>
                          <h3 className="font-bold text-sm text-white mt-0.5 truncate">{ev.name}</h3>
                          <p className="text-xs text-slate-400 truncate">{ev.venue}</p>
                        </div>
                        <div className="flex items-center justify-between pt-2 border-t border-slate-800/80">
                          <span className="text-sm font-bold text-emerald-400">{formatINR(ev.ticket_price)}</span>
                          <span className="text-[11px] text-slate-400">{ev.seats_available} left</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* Search, Date Range & Filter Bar */}
              <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
                  <div className="md:col-span-2 relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                    <input
                      type="text"
                      value={keyword}
                      onChange={(e) => setKeyword(e.target.value)}
                      placeholder="Search concerts, tech, venues, codes..."
                      className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm focus:outline-none focus:border-rose-500"
                    />
                  </div>
                  <input
                    type="text"
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    placeholder="Category (e.g. concert)"
                    className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm focus:outline-none focus:border-rose-500"
                  />
                  <input
                    type="text"
                    value={venueFilter}
                    onChange={(e) => setVenueFilter(e.target.value)}
                    placeholder="Venue filter..."
                    className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm focus:outline-none focus:border-rose-500"
                  />
                  <select
                    value={`${sortBy}:${sortOrder}`}
                    onChange={(e) => {
                      const [sb, so] = e.target.value.split(':');
                      setSortBy(sb);
                      setSortOrder(so);
                    }}
                    className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm focus:outline-none focus:border-rose-500"
                  >
                    <option value="date_time:asc">Date: Soonest First</option>
                    <option value="ticket_price:asc">Price: Low to High</option>
                    <option value="ticket_price:desc">Price: High to Low</option>
                    <option value="seats_available:desc">Most Seats Available</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-1.5 text-xs text-slate-300">
                      <span>From:</span>
                      <input
                        type="date"
                        aria-label="Start Date"
                        value={startDateFilter}
                        onChange={(e) => setStartDateFilter(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-white"
                      />
                    </label>
                    <label className="flex items-center gap-1.5 text-xs text-slate-300">
                      <span>To:</span>
                      <input
                        type="date"
                        aria-label="End Date"
                        value={endDateFilter}
                        onChange={(e) => setEndDateFilter(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-white"
                      />
                    </label>
                    <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={availableOnly}
                        onChange={(e) => setAvailableOnly(e.target.checked)}
                        className="rounded border-slate-700 bg-slate-950 text-rose-600"
                      />
                      Available seats only
                    </label>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => fetchEvents()}
                      className="px-4 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold"
                    >
                      Apply Filters
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setKeyword('');
                        setCategoryFilter('');
                        setVenueFilter('');
                        setStartDateFilter('');
                        setEndDateFilter('');
                        setAvailableOnly(false);
                        setSortBy('date_time');
                        setSortOrder('asc');
                        fetchEvents(token, {
                          keyword: '',
                          category: '',
                          venue: '',
                          startDate: '',
                          endDate: '',
                          availableOnly: false,
                          sortBy: 'date_time',
                          sortOrder: 'asc',
                        });
                      }}
                      className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-300"
                    >
                      Reset
                    </button>
                  </div>
                </div>
              </section>

              {/* Events Grid */}
              {events.length === 0 ? (
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-10 text-center text-slate-400">
                  No events match your current filters.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                  {events.map((ev) => {
                    const isSoldOut = ev.seats_available <= 0;
                    const isFav = wishlistIds.includes(ev.id);
                    return (
                      <div
                        key={ev.id}
                        tabIndex={0}
                        onClick={(e) => !e.target.closest('button,input') && setDetail(ev)}
                        onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && setDetail(ev)}
                        className="event-card bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden flex flex-col justify-between hover:border-slate-700 transition"
                      >
                        <div>
                          <div className="relative h-44 w-full bg-slate-950 overflow-hidden">
                            <img
                              src={getEventPoster(ev)}
                              alt={ev.name}
                              className="w-full h-full object-cover object-center"
                            />
                            <span className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-slate-950/85 backdrop-blur text-[11px] font-semibold uppercase text-rose-300 border border-slate-800">
                              {ev.category}
                            </span>
                            {!isAdmin && (
                              <button
                                type="button"
                                onClick={() => handleToggleWishlist(ev.id)}
                                className={`absolute z-10 top-3 right-3 p-2 rounded-full backdrop-blur border transition ${
                                  isFav
                                    ? 'bg-rose-600 border-rose-500 text-white'
                                    : 'bg-slate-950/75 border-slate-700 text-slate-300 hover:text-white'
                                }`}
                                title="Save to Favourites"
                              >
                                <Heart className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
                              </button>
                            )}
                          </div>

                          <div className="p-4 space-y-2">
                            <div className="flex items-center justify-between text-xs text-slate-400">
                              <span className="font-mono text-[11px] text-slate-500">{ev.event_code}</span>
                              <span
                                className={`font-semibold ${
                                  isSoldOut ? 'text-red-400' : 'text-emerald-400'
                                }`}
                              >
                                {isSoldOut ? 'Sold Out' : `${ev.seats_available} seats left`}
                              </span>
                            </div>

                            <h3 className="text-lg font-bold text-white leading-snug">{ev.name}</h3>

                            <div className="space-y-1 text-xs text-slate-400">
                              <p className="flex items-center gap-1.5">
                                <MapPin className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                                <span>
                                  {ev.venue} • {ev.city || selectedCity}
                                </span>
                              </p>
                              <p className="flex items-center gap-1.5">
                                <Calendar className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                                <span>{new Date(ev.date_time).toLocaleString()}</span>
                              </p>
                            </div>
                          </div>
                        </div>

                        <div className="p-4 pt-3 border-t border-slate-800/80 flex items-center justify-between gap-2">
                          <div>
                            <p className="text-[11px] text-slate-400">Ticket Price</p>
                            <p className="text-lg font-bold text-white">{formatINR(ev.ticket_price)}</p>
                          </div>

                          {isAdmin ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditEventModal(ev)}
                                className="flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => setActiveTab('admin')}
                                className="px-3 py-2 rounded-xl bg-rose-600/20 hover:bg-rose-600/30 text-xs font-semibold text-rose-300"
                              >
                                Studio
                              </button>
                            </div>
                          ) : isSoldOut ? (
                            <button
                              type="button"
                              onClick={() => handleJoinWaitlist(ev.id)}
                              disabled={loading}
                              className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-xs font-semibold text-white"
                            >
                              Join Waitlist
                            </button>
                          ) : (
                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                min="1"
                                max={ev.seats_available}
                                value={ticketCounts[ev.id] || 1}
                                onChange={(e) =>
                                  setTicketCounts((prev) => ({
                                    ...prev,
                                    [ev.id]: Math.max(1, Number(e.target.value)),
                                  }))
                                }
                                className="w-14 px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-center"
                              />
                              <button
                                type="button"
                                onClick={() => openCheckoutWithHold(ev)}
                                disabled={loading}
                                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white"
                              >
                                Book
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {/* ADMIN STUDIO TAB */}
          {activeTab === 'admin' && isAdmin && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Create Event Form */}
                <form
                  onSubmit={handleCreateEvent}
                  className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4"
                >
              <textarea aria-label="Event description" placeholder="Event description" rows={3} maxLength={2000}
                value={newEvent.description || ''}
                onChange={(e) => setNewEvent({ ...newEvent, description: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm" />
                  <div className="flex items-center gap-2">
                    <Plus className="w-5 h-5 text-rose-400" />
                    <h2 className="text-lg font-bold">Create New Event</h2>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Event Code</label>
                      <input
                        type="text"
                        required
                        value={newEvent.event_code}
                        onChange={(e) => setNewEvent({ ...newEvent, event_code: e.target.value })}
                        placeholder="EVT-PUNE-101"
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Category</label>
                      <select
                        value={newEvent.category}
                        onChange={(e) => setNewEvent({ ...newEvent, category: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                      >
                        <option value="concert">Concert</option>
                        <option value="conference">Conference</option>
                        <option value="sports">Sports</option>
                        <option value="theatre">Theatre</option>
                        <option value="workshop">Workshop</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Event Name</label>
                    <input
                      type="text"
                      required
                      value={newEvent.name}
                      onChange={(e) => setNewEvent({ ...newEvent, name: e.target.value })}
                      placeholder="Pune Indie Live Night"
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Venue</label>
                      <input
                        type="text"
                        required
                        value={newEvent.venue}
                        onChange={(e) => setNewEvent({ ...newEvent, venue: e.target.value })}
                        placeholder="Liberty Square Arena"
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">City</label>
                      <input
                        type="text"
                        required
                        value={newEvent.city}
                        onChange={(e) => setNewEvent({ ...newEvent, city: e.target.value })}
                        placeholder="Pune"
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Date &amp; Time</label>
                      <input
                        type="datetime-local"
                        required
                        value={newEvent.date_time}
                        onChange={(e) => setNewEvent({ ...newEvent, date_time: e.target.value })}
                        className="w-full px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Price (₹)</label>
                      <input
                        type="number"
                        min="0.01" step="any"
                        required
                        value={newEvent.ticket_price}
                        onChange={(e) => setNewEvent({ ...newEvent, ticket_price: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Total Seats</label>
                      <input
                        type="number"
                        min="1"
                        required
                        value={newEvent.seats_available}
                        onChange={(e) => setNewEvent({ ...newEvent, seats_available: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                      />
                    </div>
                  </div>

                  {/* Poster Upload or Link */}
                  <div className="space-y-2 bg-slate-950/70 p-3.5 rounded-xl border border-slate-800">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-300">Event Poster</span>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => setImageInputMode('upload')}
                          className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium ${
                            imageInputMode === 'upload'
                              ? 'bg-rose-600 text-white'
                              : 'bg-slate-800 text-slate-300'
                          }`}
                        >
                          <Upload className="w-3 h-3" />
                          Device Upload
                        </button>
                        <button
                          type="button"
                          onClick={() => setImageInputMode('link')}
                          className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium ${
                            imageInputMode === 'link'
                              ? 'bg-rose-600 text-white'
                              : 'bg-slate-800 text-slate-300'
                          }`}
                        >
                          <Link2 className="w-3 h-3" />
                          Image Link
                        </button>
                      </div>
                    </div>

                    {imageInputMode === 'upload' ? (
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => handleFileUpload(e, 'create')}
                        className="block w-full text-xs text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-rose-600 file:text-white hover:file:bg-rose-500"
                      />
                    ) : (
                      <input
                        type="url"
                        value={newEvent.image_url}
                        onChange={(e) => setNewEvent({ ...newEvent, image_url: e.target.value })}
                        placeholder="https://example.com/poster.jpg"
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                      />
                    )}

                    {newEvent.image_url && (
                      <div className="h-28 w-full rounded-lg overflow-hidden bg-slate-900 border border-slate-800">
                        <img
                          src={newEvent.image_url}
                          alt="Poster preview"
                          className="w-full h-full object-cover object-center"
                        />
                      </div>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 font-semibold text-sm transition"
                  >
                    {loading ? 'Publishing...' : 'Publish Event'}
                  </button>
                </form>

                {/* Analytics & Insights Panel */}
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5">
                  <div className="flex items-center gap-2">
                    <BarChart3 className="w-5 h-5 text-rose-400" />
                    <h2 className="text-lg font-bold">Analytics &amp; Insights</h2>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="bg-slate-950 border border-slate-800 rounded-xl p-3.5">
                      <p className="text-[11px] text-slate-400">Confirmed Revenue</p>
                      <p className="text-xl font-bold text-emerald-400 mt-1">
                        {formatINR(analyticsData?.total_revenue || 0)}
                      </p>
                    </div>
                    <div className="bg-slate-950 border border-slate-800 rounded-xl p-3.5">
                      <p className="text-[11px] text-slate-400">Tickets Sold</p>
                      <p className="text-xl font-bold text-white mt-1">
                        {analyticsData?.total_tickets_sold || 0}
                      </p>
                    </div>
                    <div className="bg-slate-950 border border-slate-800 rounded-xl p-3.5">
                      <p className="text-[11px] text-slate-400">Active Bookings</p>
                      <p className="text-xl font-bold text-rose-400 mt-1">
                        {analyticsData?.confirmed_bookings_count || 0}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Revenue by Category
                    </p>
                    {analyticsData?.by_category && Object.keys(analyticsData.by_category).length > 0 ? (
                      Object.entries(analyticsData.by_category).map(([cat, stats]) => {
                        const maxRev = Math.max(
                          ...Object.values(analyticsData.by_category).map((s) => Number(s.revenue || 0)),
                          1
                        );
                        const pct = Math.min(100, Math.round((Number(stats.revenue || 0) / maxRev) * 100));
                        return (
                          <div key={cat} className="space-y-1">
                            <div className="flex justify-between text-xs">
                              <span className="capitalize font-medium text-slate-200">{cat}</span>
                              <span className="text-emerald-400 font-semibold">
                                {formatINR(stats.revenue)} ({stats.tickets} tickets)
                              </span>
                            </div>
                            <div className="h-2 w-full bg-slate-950 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-rose-500 rounded-full"
                                style={{ width: `${Math.max(pct, 6)}%` }}
                              />
                            </div>
                          </div>
                        );
                      })
                    ) : (
                      <p className="text-xs text-slate-500">Bookings will populate category bars here.</p>
                    )}
                  </div>
                </div>
              </div>

              {/* Admin Manage Own Events Table/Cards */}
              <section className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4">
                <h3 className="text-base font-bold">Manage Your Events</h3>
                <div className="space-y-3">
                  {events.map((ev) => (
                    <div
                      key={`manage-${ev.id}`}
                      className="flex flex-wrap items-center justify-between gap-3 bg-slate-950 border border-slate-800 rounded-xl p-3.5"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <img
                          src={getEventPoster(ev)}
                          alt={ev.name}
                          className="w-14 h-14 rounded-lg object-cover object-center shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="font-bold text-sm text-white truncate">{ev.name}</p>
                          <p className="text-xs text-slate-400">
                            {ev.event_code} • {ev.city || 'Pune'} • {formatINR(ev.ticket_price)} •{' '}
                            <span className="text-emerald-400 font-semibold">{ev.seats_available} seats</span>
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEditEventModal(ev)}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Edit Event
                        </button>
                        <input
                          type="number"
                          min="1"
                          value={seatTopUps[ev.id] || 10}
                          onChange={(e) =>
                            setSeatTopUps((prev) => ({
                              ...prev,
                              [ev.id]: Math.max(1, Number(e.target.value)),
                            }))
                          }
                          className="w-16 px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-center"
                        />
                        <button
                          type="button"
                          onClick={() => handleAddSeats(ev.id)}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold"
                        >
                          + Seats
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteEvent(ev.id)}
                          className="p-2 rounded-lg bg-red-600/20 hover:bg-red-600 text-red-300 hover:text-white transition"
                          title="Delete Event"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* Registered Users Directory */}
              <section className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-3">
                <div className="flex items-center gap-2">
                  <Users className="w-5 h-5 text-rose-400" />
                  <h3 className="text-base font-bold">Registered Users &amp; Activity</h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 text-slate-400">
                        <th className="py-2 pr-3">Name</th>
                        <th className="py-2 pr-3">Email</th>
                        <th className="py-2 pr-3">Age</th>
                        <th className="py-2 pr-3">Contact</th>
                        <th className="py-2 pr-3">City</th>
                        <th className="py-2 pr-3">Interests</th>
                        <th className="py-2">Bookings</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {adminUsers.map((u) => (
                        <tr key={u.id}>
                          <td className="py-2.5 pr-3 font-semibold text-white">{u.name}</td>
                          <td className="py-2.5 pr-3 text-slate-300">{u.email}</td>
                          <td className="py-2.5 pr-3 text-slate-400">{u.age || '—'}</td>
                          <td className="py-2.5 pr-3 text-slate-400">{u.contact_no || '—'}</td>
                          <td className="py-2.5 pr-3 text-slate-300">{u.location || 'Pune'}</td>
                          <td className="py-2.5 pr-3 text-slate-400">{u.interests || '—'}</td>
                          <td className="py-2.5 font-bold text-rose-400">{u.bookings_count ?? 0}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Immutable Audit Logs */}
              <section className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-3">
                <h3 className="text-base font-bold">Audit Log Trail</h3>
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {auditLogs.map((log) => (
                    <div
                      key={log.id}
                      className="flex items-center justify-between text-xs bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5"
                    >
                      <div>
                        <span className="font-mono text-rose-400 font-semibold mr-2">{log.action}</span>
                        <span className="text-slate-200">{log.details}</span>
                      </div>
                      <span className="text-[11px] text-slate-500 shrink-0 ml-2">
                        {new Date(log.created_at).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}

          {/* PRIVATE USER/ADMIN NOTIFICATIONS TAB */}
          {activeTab === 'notifications' && (
            <section className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Bell className="w-5 h-5 text-rose-400" />
                  <h2 className="text-lg font-bold">Private Notifications</h2>
                </div>
                {notifications.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setNotifications([]);
                      if (notificationsKey) localStorage.removeItem(notificationsKey);
                    }}
                    className="text-xs px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                  >
                    Clear All
                  </button>
                )}
              </div>

              {notifications.length === 0 ? (
                <p className="text-sm text-slate-400">No private notifications for this account yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {notifications.map((n) => (
                    <div
                      key={n.id}
                      className="bg-slate-950 border border-slate-800 rounded-xl p-4 flex items-start justify-between gap-3"
                    >
                      <div>
                        <p className="text-sm font-bold text-white">{n.title}</p>
                        <p className="text-xs text-slate-400 mt-0.5">{n.body}</p>
                      </div>
                      <span className="text-[11px] text-slate-500 shrink-0">{n.time}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* PROFILE TAB */}
          {activeTab === 'profile' && (
            <form
              onSubmit={handleSaveProfile}
              className="bg-slate-900 border border-slate-800 rounded-2xl p-6 max-w-2xl space-y-4"
            >
              <h2 className="text-lg font-bold">{isAdmin ? 'Admin Profile' : 'Your Profile'}</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Full Name</label>
                  <input
                    type="text"
                    value={profileForm.name}
                    onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Age</label>
                  <input
                    type="number"
                    value={profileForm.age}
                    onChange={(e) => setProfileForm({ ...profileForm, age: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Contact Number</label>
                  <input
                    type="text"
                    value={profileForm.contact_no}
                    onChange={(e) => setProfileForm({ ...profileForm, contact_no: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Preferred City</label>
                  <input
                    type="text"
                    value={profileForm.location}
                    onChange={(e) => setProfileForm({ ...profileForm, location: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Interests</label>
                <input
                  type="text"
                  value={profileForm.interests}
                  onChange={(e) => setProfileForm({ ...profileForm, interests: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-sm font-semibold"
              >
                Save Changes
              </button>
            </form>
          )}

          {/* BOOKING HISTORY TAB */}
          {activeTab === 'bookings' && !isAdmin && (
            <section className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4">
              <h2 className="text-lg font-bold">Your Booking History</h2>
              {bookings.length === 0 ? (
                <p className="text-sm text-slate-400">You have no bookings yet.</p>
              ) : (
                <div className="space-y-3">
                  {bookings.map((b) => {
                    const ev = eventMap[b.event_id];
                    return (
                      <div
                        key={b.id}
                        className="bg-slate-950 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-white">
                              {ev ? ev.name : `Event #${b.event_id}`}
                            </span>
                            <span
                              className={`text-[11px] px-2 py-0.5 rounded-full font-semibold uppercase ${
                                b.status === 'confirmed'
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-slate-800 text-slate-400'
                              }`}
                            >
                              {b.status}
                            </span>
                          </div>
                          <p className="text-xs text-slate-400 mt-1">
                            Booking #{b.id} • {b.tickets} ticket(s) • Total:{' '}
                            <span className="text-emerald-400 font-semibold">{formatINR(b.total_price)}</span>
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          {b.status === 'confirmed' && (
                            <>
                              <button
                                type="button"
                                onClick={() => setSelectedTicketModal({ booking: b, event: ev })}
                                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold"
                              >
                                View M-Ticket
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCancelBooking(b.id)}
                                className="px-3 py-1.5 rounded-lg bg-red-600/20 hover:bg-red-600 text-red-300 hover:text-white text-xs font-semibold transition"
                              >
                                Cancel
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* FAVOURITES TAB */}
          {activeTab === 'favourites' && !isAdmin && (
            <section className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4">
              <h2 className="text-lg font-bold">Your Favourites</h2>
              {favouriteEvents.length === 0 ? (
                <p className="text-sm text-slate-400">Tap the heart icon on any event to save it here.</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {favouriteEvents.map((ev) => (
                    <div
                      key={`fav-${ev.id}`}
                      className="bg-slate-950 border border-slate-800 rounded-xl p-4 flex items-center justify-between gap-3"
                    >
                      <div>
                        <p className="font-bold text-white">{ev.name}</p>
                        <p className="text-xs text-slate-400">
                          {ev.venue} • {formatINR(ev.ticket_price)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleToggleWishlist(ev.id)}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* SETTINGS & HELP TABS */}
          {activeTab === 'settings' && (
            <section className="bg-slate-900 border border-slate-800 rounded-2xl p-6 max-w-xl space-y-3">
              <h2 className="text-lg font-bold">Settings</h2>
              <div>
                <p className="text-sm text-slate-300 mb-2">Theme</p>
                <div className="flex gap-2">
                  {[['default', 'Default'], ['dark', 'Dark'], ['light', 'White']].map(([id, label]) => (
                    <button key={id} type="button" aria-pressed={theme === id} onClick={() => setTheme(id)}
                      className={`px-4 py-2 rounded-xl text-sm border ${theme === id ? 'bg-rose-600 border-rose-500 text-white' : 'border-slate-700 text-slate-300'}`}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-sm text-slate-300">
                Active City: <span className="font-bold text-white">{selectedCity}</span>
              </p>
              <p className="text-xs text-slate-400">
                Seat holds automatically release back into the available pool if checkout is cancelled.
              </p>
            </section>
          )}

          {activeTab === 'help' && (
            <section className="bg-slate-900 border border-slate-800 rounded-2xl p-6 max-w-2xl space-y-3">
              <h2 className="text-lg font-bold">Help &amp; FAQs</h2>
              <div className="space-y-2 text-sm text-slate-300">
                <p>
                  <strong className="text-white">How does seat hold &amp; checkout work?</strong> Clicking Book
                  reserves your seats temporarily while you complete payment; closing or cancelling releases those
                  seats immediately.
                </p>
                <p>
                  <strong className="text-white">When can I cancel a booking?</strong> You can cancel your own
                  confirmed booking before the event starts to restore seats to the pool.
                </p>
              </div>
            </section>
          )}
        </main>
      </div>

      {/* EDIT EVENT MODAL (ADMIN) */}
      {editingEvent && isAdmin && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEditedEvent}
            className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
              <textarea aria-label="Event description" placeholder="Event description" rows={3} maxLength={2000}
                value={editingEvent.description || ''}
                onChange={(e) => setEditingEvent({ ...editingEvent, description: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm" />
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">Edit Event</h3>
              <button
                type="button"
                onClick={() => setEditingEvent(null)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Event Code</label>
                <input
                  type="text"
                  required
                  value={editingEvent.event_code}
                  onChange={(e) => setEditingEvent({ ...editingEvent, event_code: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Category</label>
                <input
                  type="text"
                  required
                  value={editingEvent.category}
                  onChange={(e) => setEditingEvent({ ...editingEvent, category: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Event Name</label>
              <input
                type="text"
                required
                value={editingEvent.name}
                onChange={(e) => setEditingEvent({ ...editingEvent, name: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Venue</label>
                <input
                  type="text"
                  required
                  value={editingEvent.venue}
                  onChange={(e) => setEditingEvent({ ...editingEvent, venue: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">City</label>
                <input
                  type="text"
                  required
                  value={editingEvent.city}
                  onChange={(e) => setEditingEvent({ ...editingEvent, city: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Date &amp; Time</label>
                <input
                  type="datetime-local"
                  value={editingEvent.date_time}
                  onChange={(e) => setEditingEvent({ ...editingEvent, date_time: e.target.value })}
                  className="w-full px-2 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Price (₹)</label>
                <input
                  type="number"
                  min="1"
                  required
                  value={editingEvent.ticket_price}
                  onChange={(e) => setEditingEvent({ ...editingEvent, ticket_price: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Seats Left</label>
                <input
                  type="number"
                  min="0"
                  required
                  value={editingEvent.seats_available}
                  onChange={(e) => setEditingEvent({ ...editingEvent, seats_available: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                />
              </div>
            </div>

            <div className="space-y-2 bg-slate-950/70 p-3 rounded-xl border border-slate-800">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-300">Poster Image</span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setEditImageMode('upload')}
                    className={`px-2.5 py-1 rounded-lg text-xs ${
                      editImageMode === 'upload' ? 'bg-rose-600 text-white' : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    Upload
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditImageMode('link')}
                    className={`px-2.5 py-1 rounded-lg text-xs ${
                      editImageMode === 'link' ? 'bg-rose-600 text-white' : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    Link
                  </button>
                </div>
              </div>
              {editImageMode === 'upload' ? (
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleFileUpload(e, 'edit')}
                  className="block w-full text-xs text-slate-300"
                />
              ) : (
                <input
                  type="url"
                  value={editingEvent.image_url}
                  onChange={(e) => setEditingEvent({ ...editingEvent, image_url: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                />
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingEvent(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading}
                className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* INSTANT CHECKOUT & INVOICE MODAL */}
      {checkoutModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-rose-400" />
                <h3 className="text-lg font-bold">Instant Checkout &amp; Invoice</h3>
              </div>
              <button
                type="button"
                onClick={() => setConfirmCancelPrompt(true)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-400">Event</span>
                <span className="font-semibold text-white">{checkoutModal.event.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Hold ID &amp; Expiry</span>
                <span className="text-rose-300 flex items-center gap-1">
                  <Clock className="w-3 h-3" /> #{checkoutModal.hold.id}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Ticket Rate × Qty</span>
                <span className="text-slate-200">
                  {formatINR(checkoutModal.unitPrice)} × {checkoutModal.qty}
                </span>
              </div>
              <div className="pt-2 border-t border-slate-800 flex justify-between text-sm font-bold">
                <span className="text-white">Total Payable</span>
                <span className="text-emerald-400">{formatINR(checkoutModal.total)}</span>
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Payment Method</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
              >
                <option value="UPI / GPay / PhonePe">UPI / GPay / PhonePe</option>
                <option value="Debit / Credit Card">Debit / Credit Card</option>
                <option value="NetBanking">NetBanking</option>
              </select>
            </div>

            {confirmCancelPrompt ? (
              <div className="bg-red-950/60 border border-red-500/40 rounded-xl p-3.5 space-y-3">
                <p className="text-xs font-semibold text-red-200">
                  Are you cancelling? Your {checkoutModal.qty} held seat(s) will be released immediately.
                </p>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmCancelPrompt(false)}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 text-xs font-medium"
                  >
                    Keep Paying
                  </button>
                  <button
                    type="button"
                    onClick={releaseHoldAndCloseCheckout}
                    disabled={processingPayment}
                    className="px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-semibold text-white"
                  >
                    Yes, Release Seats
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setConfirmCancelPrompt(true)}
                  className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-300"
                >
                  Cancel Checkout
                </button>
                <button
                  type="button"
                  onClick={confirmCheckoutPayment}
                  disabled={processingPayment}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white flex items-center justify-center gap-1.5"
                >
                  <Lock className="w-3.5 h-3.5" />
                  {processingPayment
                    ? 'Processing...'
                    : `Pay ${formatINR(checkoutModal.total)} & Confirm Tickets`}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* M-TICKET MODAL */}
      {selectedTicketModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">Confirmed M-Ticket</h3>
              <button
                type="button"
                onClick={() => setSelectedTicketModal(null)}
                className="p-1.5 rounded-lg bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-slate-950 border border-dashed border-slate-700 rounded-xl p-4 space-y-2 text-xs">
              <p className="text-base font-bold text-white">
                {selectedTicketModal.event?.name || `Event #${selectedTicketModal.booking.event_id}`}
              </p>
              <p className="text-slate-400">
                Booking ID: <span className="text-white font-mono">#{selectedTicketModal.booking.id}</span>
              </p>
              <p className="text-slate-400">
                Tickets: <span className="text-white font-semibold">{selectedTicketModal.booking.tickets}</span>
              </p>
              <p className="text-slate-400">
                Amount Paid:{' '}
                <span className="text-emerald-400 font-bold">
                  {formatINR(selectedTicketModal.booking.total_price)}
                </span>
              </p>
            </div>
          </div>
        </div>
      )}
      {askLogout && (
        <LogoutDialog onNo={() => setAskLogout(false)} onYes={() => { setAskLogout(false); setDetail(null); handleLogout(); }} />
      )}
      {detail && (
        <EventDialog
          event={detail}
          poster={getEventPoster(detail)}
          price={formatINR(detail.ticket_price)}
          qty={ticketCounts[detail.id] || 1}
          onQty={(n) => setTicketCounts((prev) => ({ ...prev, [detail.id]: n }))}
          canBook={!isAdmin && detail.seats_available > 0}
          onBook={() => { setDetail(null); openCheckoutWithHold(detail); }}
          onClose={() => setDetail(null)}
        />
      )}
    </div>
  );
}