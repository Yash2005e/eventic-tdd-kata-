import React, { useEffect, useMemo, useState } from 'react';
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
  Clock,
  Flame,
  ScrollText,
  BellPlus,
  Moon,
  Sun,
  TrendingUp,
  SlidersHorizontal,
  ArrowUpRight,
  Layers,
  Activity,
} from 'lucide-react';

// Support Vercel environment variables with clean local fallback
const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:8000';

/**
 * Safely decodes the payload of a JWT token without external dependencies.
 */
function parseJwt(token) {
  try {
    return JSON.parse(atob(token.split('.')[1]));
  } catch {
    return null;
  }
}

/**
 * Mirrors backend PricingPolicy scarcity multipliers so users see real-time
 * surge pricing before clicking Book.
 */
function computeDynamicPricing(basePrice, seatsAvailable, initialSeats) {
  const baseline = initialSeats && initialSeats > 0 ? initialSeats : seatsAvailable;
  if (!baseline || seatsAvailable <= 0) {
    return { unitPrice: basePrice, multiplier: 1, tier: 'standard' };
  }
  const ratio = seatsAvailable / baseline;
  if (ratio < 0.1) {
    return { unitPrice: Number((basePrice * 1.3).toFixed(2)), multiplier: 1.3, tier: 'peak' };
  }
  if (ratio < 0.25) {
    return { unitPrice: Number((basePrice * 1.15).toFixed(2)), multiplier: 1.15, tier: 'surge' };
  }
  return { unitPrice: Number(basePrice.toFixed(2)), multiplier: 1, tier: 'standard' };
}

/**
 * Formats a remaining countdown string (MM:SS) for active seat holds.
 */
function formatCountdown(expiresAtIso, nowMs) {
  const diffSec = Math.max(0, Math.floor((new Date(expiresAtIso).getTime() - nowMs) / 1000));
  const mins = String(Math.floor(diffSec / 60)).padStart(2, '0');
  const secs = String(diffSec % 60).padStart(2, '0');
  return { label: `${mins}:${secs}`, expired: diffSec === 0 };
}

const CATEGORY_GRADIENTS = {
  concert: 'from-fuchsia-600 via-purple-600 to-indigo-600',
  conference: 'from-cyan-600 via-blue-600 to-indigo-700',
  sports: 'from-emerald-500 via-teal-600 to-cyan-700',
  theatre: 'from-amber-500 via-orange-600 to-rose-600',
};

export default function App() {
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('eventic_theme') === 'dark');
  const [token, setToken] = useState(() => localStorage.getItem('eventic_token') || '');
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem('eventic_token');
    return saved ? parseJwt(saved) : null;
  });

  // Auth form state
  const [authMode, setAuthMode] = useState('login');
  const [authForm, setAuthForm] = useState({ name: '', email: '', password: '' });

  // Navigation & domain data state
  const [activeTab, setActiveTab] = useState('events');
  const [events, setEvents] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [activeHolds, setActiveHolds] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [actionId, setActionId] = useState(null);
  const [toast, setToast] = useState(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Search & sort filters
  const [filters, setFilters] = useState({
    name: '',
    venue: '',
    category: '',
    min_price: '',
    max_price: '',
  });
  const [sortBy, setSortBy] = useState('date_asc');

  // Booking quantities keyed by event id
  const [ticketCounts, setTicketCounts] = useState({});

  // Admin create event & add seats state
  const [newEvent, setNewEvent] = useState({
    event_code: '',
    name: '',
    venue: '',
    category: 'concert',
    date_time: '',
    ticket_price: '',
    seats_available: '',
  });
  const [seatTopUps, setSeatTopUps] = useState({});

  // Persist theme preference
  useEffect(() => {
    localStorage.setItem('eventic_theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  // Live 1-second ticker for active seat hold countdowns
  useEffect(() => {
    if (activeHolds.length === 0) return undefined;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [activeHolds.length]);

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  const authHeaders = token
    ? { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
    : { 'Content-Type': 'application/json' };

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
      setUser(parseJwt(loginData.access_token));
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
    setActiveHolds([]);
    setAuditLogs([]);
  };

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
      setEvents(Array.isArray(data) ? data : []);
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
        setBookings(data);
      }
    } catch {
      showToast('Failed to load bookings', 'error');
    }
  };

  const fetchAuditLogs = async () => {
    if (!token || user?.role !== 'admin') return;
    try {
      const res = await fetch(`${API_BASE}/api/admin/audit-logs`, { headers: authHeaders });
      if (res.ok) {
        const data = await res.json();
        setAuditLogs(data);
      }
    } catch {
      showToast('Failed to load audit logs', 'error');
    }
  };

  useEffect(() => {
    if (token) {
      fetchEvents(false);
      fetchBookings();
      if (user?.role === 'admin') fetchAuditLogs();
    }
  }, [token]);

  // Client-side instant filtering & sorting layered on top of API results for snappy UX
  const displayedEvents = useMemo(() => {
    const filtered = events.filter((ev) => {
      if (filters.name && !ev.name.toLowerCase().includes(filters.name.toLowerCase())) return false;
      if (filters.venue && !ev.venue.toLowerCase().includes(filters.venue.toLowerCase())) return false;
      if (filters.category && ev.category.toLowerCase() !== filters.category.toLowerCase()) return false;
      if (filters.min_price !== '' && ev.ticket_price < Number(filters.min_price)) return false;
      if (filters.max_price !== '' && ev.ticket_price > Number(filters.max_price)) return false;
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'price_asc') return a.ticket_price - b.ticket_price;
      if (sortBy === 'price_desc') return b.ticket_price - a.ticket_price;
      if (sortBy === 'seats_desc') return b.seats_available - a.seats_available;
      return new Date(a.date_time).getTime() - new Date(b.date_time).getTime();
    });
  }, [events, filters, sortBy]);

  // High-level metrics for hero stats bar
  const dashboardStats = useMemo(() => {
    const totalSeats = events.reduce((acc, ev) => acc + (ev.seats_available || 0), 0);
    const confirmedBookings = bookings.filter((b) => b.status === 'confirmed');
    const totalSpent = confirmedBookings.reduce((acc, b) => acc + (b.total_price || 0), 0);
    return {
      upcomingCount: events.length,
      totalSeats,
      activeBookingsCount: confirmedBookings.length,
      totalSpent: totalSpent.toFixed(2),
    };
  }, [events, bookings]);

  // Idempotent ticket booking using unique client Idempotency-Key per action
  const handleBookTickets = async (eventId) => {
    const tickets = Number(ticketCounts[eventId] || 1);
    const idempotencyKey = `web-${eventId}-${tickets}-${Date.now()}`;
    setActionId(`book-${eventId}`);
    try {
      const res = await fetch(`${API_BASE}/api/events/${eventId}/book`, {
        method: 'POST',
        headers: { ...authHeaders, 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify({ tickets }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Booking failed');
      showToast(`Booked ${tickets} ticket(s) for $${data.total_price}!`);
      fetchEvents(false);
      fetchBookings();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setActionId(null);
    }
  };

  // Temporary 10-minute seat hold
  const handleHoldSeats = async (ev) => {
    const tickets = Number(ticketCounts[ev.id] || 1);
    setActionId(`hold-${ev.id}`);
    try {
      const res = await fetch(`${API_BASE}/api/events/${ev.id}/hold`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ tickets, ttl_minutes: 10 }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Could not hold seats');
      setActiveHolds((prev) => [{ ...data, event_name: ev.name }, ...prev]);
      showToast(`Held ${tickets} seat(s) for 10 mins!`);
      fetchEvents(false);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setActionId(null);
    }
  };

  const handleConfirmHold = async (holdId) => {
    setActionId(`confirm-${holdId}`);
    try {
      const res = await fetch(`${API_BASE}/api/holds/${holdId}/confirm`, {
        method: 'POST',
        headers: authHeaders,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Hold confirmation failed');
      setActiveHolds((prev) => prev.filter((h) => h.id !== holdId));
      showToast(`Hold confirmed into Booking #${data.id} ($${data.total_price})!`);
      fetchEvents(false);
      fetchBookings();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setActionId(null);
    }
  };

  // Join FIFO waitlist when sold out
  const handleJoinWaitlist = async (ev) => {
    const tickets = Number(ticketCounts[ev.id] || 1);
    setActionId(`waitlist-${ev.id}`);
    try {
      const res = await fetch(`${API_BASE}/api/events/${ev.id}/waitlist`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ tickets }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Waitlist join failed');
      showToast(`Joined FIFO waitlist (#${data.id}) for ${ev.name}! You'll auto-book if seats open.`);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setActionId(null);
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
      showToast('Booking cancelled and seats restored (or auto-assigned to waitlist).');
      fetchEvents(false);
      fetchBookings();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setActionId(null);
    }
  };

  const handleCreateEvent = async (e) => {
    e.preventDefault();
    try {
      const payload = {
        ...newEvent,
        date_time: new Date(newEvent.date_time).toISOString(),
        ticket_price: Number(newEvent.ticket_price),
        seats_available: Number(newEvent.seats_available),
      };
      const res = await fetch(`${API_BASE}/api/events`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Failed to create event');
      showToast(`Created event ${data.event_code}!`);
      setNewEvent({
        event_code: '',
        name: '',
        venue: '',
        category: 'concert',
        date_time: '',
        ticket_price: '',
        seats_available: '',
      });
      fetchEvents(false);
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
      fetchEvents(false);
      fetchAuditLogs();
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
      showToast('Event deleted');
      fetchEvents(false);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  // ==================== AUTH SCREEN ====================
  if (!token) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-950 via-indigo-950 to-purple-950 flex items-center justify-center p-4 relative overflow-hidden">
        {/* Ambient Glowing Orbs */}
        <div className="pointer-events-none absolute -top-24 -left-24 w-96 h-96 rounded-full bg-indigo-600/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -right-24 w-96 h-96 rounded-full bg-fuchsia-600/20 blur-3xl" />

        {toast && (
          <div
            role="status"
            className={`fixed top-5 right-5 px-4 py-3 rounded-xl shadow-2xl text-white text-sm font-medium z-50 backdrop-blur-md ${
              toast.type === 'error' ? 'bg-rose-600/95' : 'bg-emerald-600/95'
            }`}
          >
            {toast.message}
          </div>
        )}

        <div className="bg-white/95 backdrop-blur-xl w-full max-w-md rounded-3xl shadow-2xl border border-white/20 p-8 relative z-10">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2.5 text-indigo-600 font-extrabold text-2xl tracking-tight">
              <div className="p-2 rounded-xl bg-indigo-600 text-white shadow-md shadow-indigo-500/30">
                <Ticket className="w-6 h-6" />
              </div>
              <span>Eventic</span>
            </div>
            <span className="text-[11px] font-semibold uppercase tracking-wider px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700">
              Live Ticketing
            </span>
          </div>
          <p className="text-slate-500 text-sm mb-6">
            Discover concerts, tech summits, sports & live theatre.
          </p>

          <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-xl mb-6">
            <button
              type="button"
              onClick={() => setAuthMode('login')}
              className={`py-2 rounded-lg text-sm font-semibold transition ${
                authMode === 'login' ? 'bg-white shadow-sm text-indigo-600' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => setAuthMode('register')}
              className={`py-2 rounded-lg text-sm font-semibold transition ${
                authMode === 'register' ? 'bg-white shadow-sm text-indigo-600' : 'text-slate-600 hover:text-slate-900'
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
                  className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 transition"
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
                className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 transition"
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
                className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 transition"
              />
            </div>
            <button
              disabled={loading}
              type="submit"
              className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-2.5 rounded-xl transition shadow-lg shadow-indigo-600/25"
            >
              {loading ? 'Please wait...' : authMode === 'login' ? 'Sign In' : 'Register & Sign In'}
            </button>
          </form>

          {authMode === 'login' && (
            <div className="mt-6 pt-5 border-t border-slate-200">
              <p className="text-xs text-slate-400 text-center mb-2.5">One-Click Demo Credentials</p>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setAuthForm({ name: '', email: 'user@eventic.com', password: 'User123!' })}
                  className="text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 py-2.5 rounded-xl font-semibold transition"
                >
                  Demo User
                </button>
                <button
                  type="button"
                  onClick={() => setAuthForm({ name: '', email: 'admin@eventic.com', password: 'Admin123!' })}
                  className="text-xs bg-indigo-50 hover:bg-indigo-100 text-indigo-700 py-2.5 rounded-xl font-semibold transition"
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

  // ==================== MAIN DASHBOARD ====================
  const surfaceBg = darkMode ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900';
  const cardBg = darkMode
    ? 'bg-slate-900/90 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200/90 text-slate-900';
  const inputBg = darkMode
    ? 'bg-slate-800 border-slate-700 text-slate-100 placeholder-slate-400'
    : 'bg-white border-slate-300 text-slate-900 placeholder-slate-400';

  return (
    <div className={`min-h-screen transition-colors duration-200 ${surfaceBg}`}>
      {toast && (
        <div
          role="status"
          className={`fixed top-5 right-5 px-4 py-3 rounded-xl shadow-2xl text-white text-sm font-medium z-50 flex items-center gap-2 ${
            toast.type === 'error' ? 'bg-rose-600' : 'bg-emerald-600'
          }`}
        >
          {toast.type === 'error' ? <XCircle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Glass Sticky Top Navbar */}
      <header
        className={`sticky top-0 z-30 backdrop-blur-xl border-b transition-colors ${
          darkMode ? 'bg-slate-900/80 border-slate-800' : 'bg-white/85 border-slate-200'
        }`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 font-extrabold text-xl tracking-tight text-indigo-500">
            <div className="p-1.5 rounded-xl bg-indigo-600 text-white shadow-sm">
              <Ticket className="w-5 h-5" />
            </div>
            <span className={darkMode ? 'text-white' : 'text-slate-900'}>Eventic</span>
          </div>

          <nav className="flex items-center gap-1.5 overflow-x-auto py-1">
            <button
              onClick={() => setActiveTab('events')}
              className={`px-3.5 py-2 rounded-xl text-sm font-semibold whitespace-nowrap transition ${
                activeTab === 'events'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : darkMode
                  ? 'text-slate-300 hover:bg-slate-800'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Upcoming Events
            </button>
            <button
              onClick={() => {
                setActiveTab('bookings');
                fetchBookings();
              }}
              className={`px-3.5 py-2 rounded-xl text-sm font-semibold whitespace-nowrap transition ${
                activeTab === 'bookings'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : darkMode
                  ? 'text-slate-300 hover:bg-slate-800'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              My Bookings ({bookings.length})
            </button>
            {user?.role === 'admin' && (
              <>
                <button
                  onClick={() => setActiveTab('admin')}
                  className={`px-3.5 py-2 rounded-xl text-sm font-semibold whitespace-nowrap flex items-center gap-1.5 transition ${
                    activeTab === 'admin'
                      ? 'bg-amber-500 text-slate-950 shadow-sm'
                      : darkMode
                      ? 'text-slate-300 hover:bg-slate-800'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <ShieldCheck className="w-4 h-4" />
                  Admin Panel
                </button>
                <button
                  onClick={() => {
                    setActiveTab('audit');
                    fetchAuditLogs();
                  }}
                  className={`px-3.5 py-2 rounded-xl text-sm font-semibold whitespace-nowrap flex items-center gap-1.5 transition ${
                    activeTab === 'audit'
                      ? 'bg-purple-600 text-white shadow-sm'
                      : darkMode
                      ? 'text-slate-300 hover:bg-slate-800'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <ScrollText className="w-4 h-4" />
                  Audit Logs
                </button>
              </>
            )}
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDarkMode((prev) => !prev)}
              aria-label="Toggle color theme"
              className={`p-2 rounded-xl border transition ${
                darkMode
                  ? 'bg-slate-800 border-slate-700 text-amber-400 hover:bg-slate-700'
                  : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <span
              className={`text-xs px-3 py-1.5 rounded-full font-semibold hidden md:inline ${
                darkMode ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-700'
              }`}
            >
              {user?.email} ({user?.role})
            </span>
            <button
              onClick={handleLogout}
              className="text-slate-400 hover:text-rose-500 p-2 rounded-xl transition"
              title="Logout"
            >
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
        {/* Live Telemetry Hero Strip */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          <div className={`rounded-2xl border p-4 shadow-sm ${cardBg}`}>
            <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1">
              <span>Live Events</span>
              <Layers className="w-4 h-4 text-indigo-500" />
            </div>
            <p className="text-2xl font-extrabold">{dashboardStats.upcomingCount}</p>
          </div>
          <div className={`rounded-2xl border p-4 shadow-sm ${cardBg}`}>
            <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1">
              <span>Available Seats</span>
              <Users className="w-4 h-4 text-emerald-500" />
            </div>
            <p className="text-2xl font-extrabold">{dashboardStats.totalSeats}</p>
          </div>
          <div className={`rounded-2xl border p-4 shadow-sm ${cardBg}`}>
            <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1">
              <span>Active Tickets</span>
              <Ticket className="w-4 h-4 text-purple-500" />
            </div>
            <p className="text-2xl font-extrabold">{dashboardStats.activeBookingsCount}</p>
          </div>
          <div className={`rounded-2xl border p-4 shadow-sm ${cardBg}`}>
            <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1">
              <span>Confirmed Spend</span>
              <Activity className="w-4 h-4 text-amber-500" />
            </div>
            <p className="text-2xl font-extrabold">${dashboardStats.totalSpent}</p>
          </div>
        </section>

        {/* Active 10-Min Holds Banner with Live Countdown */}
        {activeHolds.length > 0 && (
          <div className="mb-8 bg-gradient-to-r from-amber-500/15 via-orange-500/10 to-amber-500/15 border border-amber-400/40 rounded-2xl p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400 font-bold text-sm">
                <Clock className="w-4 h-4 animate-pulse" />
                <span>Active Timed Seat Holds — Lock In Before TTL Expires</span>
              </div>
              <span className="text-xs font-mono text-amber-600 dark:text-amber-300">
                {activeHolds.length} active
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {activeHolds.map((hold) => {
                const countdown = formatCountdown(hold.expires_at, nowMs);
                return (
                  <div
                    key={hold.id}
                    className={`rounded-xl p-3.5 border flex items-center justify-between gap-3 ${cardBg}`}
                  >
                    <div>
                      <p className="font-bold text-sm">{hold.event_name}</p>
                      <p className="text-xs text-slate-400">
                        {hold.tickets} seat(s) reserved •{' '}
                        <span className="font-mono font-bold text-amber-500">
                          {countdown.expired ? 'Expired' : `${countdown.label} left`}
                        </span>
                      </p>
                    </div>
                    <button
                      disabled={countdown.expired || actionId === `confirm-${hold.id}`}
                      onClick={() => handleConfirmHold(hold.id)}
                      className="bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-slate-950 text-xs font-bold px-3.5 py-2 rounded-xl transition shrink-0"
                    >
                      Confirm Purchase
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* EVENTS TAB */}
        {activeTab === 'events' && (
          <div>
            {/* Quick Category Pills + Sort Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div className="flex flex-wrap items-center gap-2">
                {['', 'concert', 'conference', 'sports', 'theatre'].map((cat) => {
                  const active = filters.category === cat;
                  return (
                    <button
                      key={cat || 'all'}
                      type="button"
                      onClick={() => setFilters({ ...filters, category: cat })}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-semibold capitalize transition ${
                        active
                          ? 'bg-indigo-600 text-white shadow-sm'
                          : darkMode
                          ? 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                          : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {cat || 'All Experiences'}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2 text-xs">
                <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
                <select
                  aria-label="Sort events"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-medium ${inputBg}`}
                >
                  <option value="date_asc">Soonest First</option>
                  <option value="price_asc">Price: Low to High</option>
                  <option value="price_desc">Price: High to Low</option>
                  <option value="seats_desc">Most Seats Available</option>
                </select>
              </div>
            </div>

            {/* Search & Filter Bar */}
            <div className={`p-4 rounded-2xl shadow-sm border mb-8 ${cardBg}`}>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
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
                  placeholder="Min Price ($)"
                  value={filters.min_price}
                  onChange={(e) => setFilters({ ...filters, min_price: e.target.value })}
                  className={`border rounded-xl px-3 py-2 text-sm ${inputBg}`}
                />
                <input
                  type="number"
                  placeholder="Max Price ($)"
                  value={filters.max_price}
                  onChange={(e) => setFilters({ ...filters, max_price: e.target.value })}
                  className={`border rounded-xl px-3 py-2 text-sm ${inputBg}`}
                />
                <div className="flex gap-2">
                  <button
                    onClick={() => fetchEvents(true)}
                    className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl px-4 py-2 text-sm font-semibold flex items-center justify-center gap-1 transition"
                  >
                    <Search className="w-4 h-4" />
                    Filter
                  </button>
                  <button
                    onClick={() => {
                      setFilters({ name: '', venue: '', category: '', min_price: '', max_price: '' });
                      fetchEvents(false);
                    }}
                    className={`px-3 py-2 border rounded-xl text-xs font-semibold transition ${
                      darkMode
                        ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                        : 'border-slate-300 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    Reset
                  </button>
                </div>
              </div>
            </div>

            {/* Loading Skeletons */}
            {loading && events.length === 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {[1, 2, 3].map((n) => (
                  <div key={n} className={`rounded-2xl border p-6 h-72 animate-pulse ${cardBg}`} />
                ))}
              </div>
            ) : displayedEvents.length === 0 ? (
              <div className={`rounded-2xl border p-12 text-center ${cardBg}`}>
                <p className="text-lg font-bold mb-1">No matching events found</p>
                <p className="text-sm text-slate-400">Try clearing your search filters or check back soon.</p>
              </div>
            ) : (
              /* Event Cards Grid */
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {displayedEvents.map((ev) => {
                  const baseline = ev.initial_seats || Math.max(ev.seats_available, 1);
                  const fillPercent = Math.min(100, Math.max(0, Math.round((ev.seats_available / baseline) * 100)));
                  const pricing = computeDynamicPricing(ev.ticket_price, ev.seats_available, ev.initial_seats);
                  const gradient = CATEGORY_GRADIENTS[ev.category?.toLowerCase()] || CATEGORY_GRADIENTS.concert;

                  return (
                    <div
                      key={ev.id}
                      className={`rounded-2xl shadow-sm border overflow-hidden flex flex-col justify-between hover:shadow-xl hover:-translate-y-0.5 transition-all duration-200 ${cardBg}`}
                    >
                      <div>
                        {/* Dynamic Category Accent Strip */}
                        <div className={`h-2 w-full bg-gradient-to-r ${gradient}`} />

                        <div className="p-6 pb-4">
                          <div className="flex items-center justify-between gap-2 mb-3">
                            <span className="text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-indigo-500/10 text-indigo-500">
                              {ev.category}
                            </span>
                            <div className="flex items-center gap-1.5">
                              {pricing.tier !== 'standard' && ev.seats_available > 0 && (
                                <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full bg-orange-500/15 text-orange-500">
                                  <Flame className="w-3 h-3" />
                                  {pricing.tier === 'peak' ? '+30% Peak' : '+15% Surge'}
                                </span>
                              )}
                              <span className="text-xs font-mono text-slate-400">{ev.event_code}</span>
                            </div>
                          </div>

                          <h3 className="font-bold text-lg mb-2.5 line-clamp-1">{ev.name}</h3>

                          <div className="space-y-1.5 text-sm text-slate-500 dark:text-slate-400 mb-4">
                            <p className="flex items-center gap-2">
                              <MapPin className="w-4 h-4 text-indigo-400 shrink-0" />
                              <span className="truncate">{ev.venue}</span>
                            </p>
                            <p className="flex items-center gap-2">
                              <Calendar className="w-4 h-4 text-indigo-400 shrink-0" />
                              <span>{new Date(ev.date_time).toLocaleString()}</span>
                            </p>
                          </div>

                          {/* Real-Time Capacity Progress Meter */}
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-xs">
                              <span
                                className={
                                  ev.seats_available > 0
                                    ? 'text-emerald-500 font-semibold'
                                    : 'text-rose-500 font-bold'
                                }
                              >
                                {ev.seats_available > 0 ? `${ev.seats_available} seats left` : 'Sold Out'}
                              </span>
                              <span className="text-slate-400 font-mono">{fillPercent}% remaining</span>
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-300 ${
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
                        className={`px-6 py-4 border-t flex items-center justify-between gap-2 ${
                          darkMode ? 'border-slate-800 bg-slate-900/50' : 'border-slate-100 bg-slate-50/70'
                        }`}
                      >
                        <div>
                          <span className="text-[11px] uppercase tracking-wider text-slate-400 block">
                            {pricing.tier !== 'standard' && ev.seats_available > 0 ? 'Live Price' : 'Per Ticket'}
                          </span>
                          <div className="flex items-baseline gap-1.5">
                            <span className="text-xl font-extrabold">${pricing.unitPrice}</span>
                            {pricing.tier !== 'standard' && ev.seats_available > 0 && (
                              <span className="text-xs line-through text-slate-400">${ev.ticket_price}</span>
                            )}
                          </div>
                        </div>

                        {ev.seats_available > 0 ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min="1"
                              max={ev.seats_available}
                              value={ticketCounts[ev.id] || 1}
                              onChange={(e) => setTicketCounts({ ...ticketCounts, [ev.id]: e.target.value })}
                              className={`w-14 border rounded-xl px-2 py-2 text-sm text-center font-semibold ${inputBg}`}
                            />
                            <button
                              disabled={actionId === `hold-${ev.id}`}
                              onClick={() => handleHoldSeats(ev)}
                              title="Hold seats for 10 minutes"
                              className="border border-amber-400/60 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 text-xs font-bold px-2.5 py-2 rounded-xl transition"
                            >
                              Hold
                            </button>
                            <button
                              disabled={actionId === `book-${ev.id}`}
                              onClick={() => handleBookTickets(ev.id)}
                              className="bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold px-3.5 py-2 rounded-xl shadow-sm transition inline-flex items-center gap-1"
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
                })}
              </div>
            )}
          </div>
        )}

        {/* MY BOOKINGS TAB */}
        {activeTab === 'bookings' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-xl font-extrabold">My Digital Ticket Wallet</h2>
              <span className="text-xs text-slate-400">Price snapshots locked at purchase</span>
            </div>
            {bookings.length === 0 ? (
              <div className={`rounded-2xl p-12 text-center border ${cardBg}`}>
                <Ticket className="w-10 h-10 text-indigo-500 mx-auto mb-3 opacity-80" />
                <p className="font-bold text-lg mb-1">No tickets in your wallet yet</p>
                <p className="text-sm text-slate-400 mb-4">
                  Explore upcoming events to book tickets or place a 10-minute hold.
                </p>
                <button
                  onClick={() => setActiveTab('events')}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold px-4 py-2 rounded-xl"
                >
                  Browse Events
                </button>
              </div>
            ) : (
              bookings.map((bk) => (
                <div
                  key={bk.id}
                  className={`rounded-2xl p-6 border shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${cardBg}`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full ${
                          bk.status === 'confirmed'
                            ? 'bg-emerald-500/15 text-emerald-500'
                            : 'bg-rose-500/15 text-rose-500'
                        }`}
                      >
                        {bk.status === 'confirmed' ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5" />
                        )}
                        {bk.status.toUpperCase()}
                      </span>
                      <span className="text-xs font-mono text-slate-400">PASS #{bk.id}</span>
                      <span className="text-xs text-slate-400">
                        • {new Date(bk.booked_at).toLocaleString()}
                      </span>
                    </div>
                    <h3 className="font-bold text-lg">{bk.event?.name || `Event #${bk.event_id}`}</h3>
                    <p className="text-sm text-slate-400">
                      {bk.tickets} ticket(s) • Total Paid:{' '}
                      <strong className={darkMode ? 'text-white' : 'text-slate-900'}>${bk.total_price}</strong>
                    </p>
                  </div>

                  {bk.status === 'confirmed' && (
                    <button
                      disabled={actionId === `cancel-${bk.id}`}
                      onClick={() => handleCancelBooking(bk.id)}
                      className="px-4 py-2 rounded-xl border border-rose-500/40 text-rose-500 hover:bg-rose-500/10 text-sm font-semibold transition"
                    >
                      Cancel Booking
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {/* ADMIN PANEL TAB */}
        {activeTab === 'admin' && user?.role === 'admin' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            <div className={`p-6 rounded-2xl border shadow-sm h-fit ${cardBg}`}>
              <h2 className="font-bold text-lg mb-4 flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-indigo-500" />
                Create New Event
              </h2>
              <form onSubmit={handleCreateEvent} className="space-y-3">
                <input
                  required
                  placeholder="Event Code (e.g. EVT-209)"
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
                <input
                  required
                  placeholder="Venue"
                  value={newEvent.venue}
                  onChange={(e) => setNewEvent({ ...newEvent, venue: e.target.value })}
                  className={`w-full border rounded-xl px-3 py-2 text-sm ${inputBg}`}
                />
                <select
                  value={newEvent.category}
                  onChange={(e) => setNewEvent({ ...newEvent, category: e.target.value })}
                  className={`w-full border rounded-xl px-3 py-2 text-sm ${inputBg}`}
                >
                  <option value="concert">Concert</option>
                  <option value="conference">Conference</option>
                  <option value="sports">Sports</option>
                  <option value="theatre">Theatre</option>
                </select>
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
                    step="0.01"
                    min="0"
                    placeholder="Price ($)"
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
                  className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-2.5 rounded-xl text-sm transition"
                >
                  Publish Event
                </button>
              </form>
            </div>

            <div className="lg:col-span-2 space-y-3">
              <h2 className="font-bold text-lg mb-2">Manage Inventory & Seats</h2>
              {events.map((ev) => (
                <div
                  key={ev.id}
                  className={`p-5 rounded-2xl border shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${cardBg}`}
                >
                  <div>
                    <span className="text-xs font-mono text-slate-400">{ev.event_code}</span>
                    <h3 className="font-bold">{ev.name}</h3>
                    <p className="text-xs text-slate-400">
                      {ev.venue} • ${ev.ticket_price} • <strong>{ev.seats_available}</strong> seats available
                    </p>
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
                      onClick={() => handleAddSeats(ev.id)}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1"
                    >
                      <PlusCircle className="w-3.5 h-3.5" />
                      Add Seats
                    </button>
                    <button
                      onClick={() => handleDeleteEvent(ev.id)}
                      className="p-2 text-rose-500 hover:bg-rose-500/10 rounded-xl"
                      title="Delete Event"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ADMIN AUDIT LOGS TAB */}
        {activeTab === 'audit' && user?.role === 'admin' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-5 h-5 text-purple-500" />
                <h2 className="text-xl font-extrabold">Immutable Domain Audit Trail</h2>
              </div>
              <button
                onClick={fetchAuditLogs}
                className="text-xs bg-indigo-500/15 text-indigo-500 font-bold px-3.5 py-2 rounded-xl hover:bg-indigo-500/25 transition"
              >
                Refresh Logs
              </button>
            </div>
            {auditLogs.length === 0 ? (
              <div className={`rounded-2xl p-10 text-center border ${cardBg}`}>
                No audit logs recorded yet. Book, cancel, or add seats to see real-time events!
              </div>
            ) : (
              <div className={`rounded-2xl border overflow-x-auto shadow-sm ${cardBg}`}>
                <table className="w-full text-left text-sm">
                  <thead
                    className={`border-b text-xs uppercase ${
                      darkMode ? 'bg-slate-800/70 border-slate-800 text-slate-400' : 'bg-slate-50 border-slate-200 text-slate-500'
                    }`}
                  >
                    <tr>
                      <th className="px-4 py-3">Action</th>
                      <th className="px-4 py-3">Details</th>
                      <th className="px-4 py-3">Actor / Event</th>
                      <th className="px-4 py-3">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/20">
                    {auditLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="px-4 py-3 font-mono text-xs font-bold text-indigo-500">{log.action}</td>
                        <td className="px-4 py-3">{log.details}</td>
                        <td className="px-4 py-3 text-xs text-slate-400">
                          User #{log.actor_user_id} • Event #{log.event_id}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-400">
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
  );
}