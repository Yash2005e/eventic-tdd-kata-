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
} from 'lucide-react';

const API_BASE = 'http://localhost:8000';

function parseJwt(token) {
  try {
    return JSON.parse(atob(token.split('.')[1]));
  } catch {
    return null;
  }
}

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem('eventic_token') || '');
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem('eventic_token');
    return saved ? parseJwt(saved) : null;
  });

  // Auth form state
  const [authMode, setAuthMode] = useState('login');
  const [authForm, setAuthForm] = useState({ name: '', email: '', password: '' });

  // Navigation & data state
  const [activeTab, setActiveTab] = useState('events');
  const [events, setEvents] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState(null);

  // Search filters
  const [filters, setFilters] = useState({
    name: '',
    venue: '',
    category: '',
    min_price: '',
    max_price: '',
  });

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

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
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
        showToast('Account created! Logging you in...');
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
      showToast('Welcome to Eventic!');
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

  useEffect(() => {
    if (token) {
      fetchEvents(false);
      fetchBookings();
    }
  }, [token]);

  const handleBookTickets = async (eventId) => {
    const tickets = Number(ticketCounts[eventId] || 1);
    try {
      const res = await fetch(`${API_BASE}/api/events/${eventId}/book`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ tickets }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Booking failed');
      showToast(`Booked ${tickets} ticket(s) for $${data.total_price}!`);
      fetchEvents(false);
      fetchBookings();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleCancelBooking = async (bookingId) => {
    try {
      const res = await fetch(`${API_BASE}/api/bookings/${bookingId}/cancel`, {
        method: 'POST',
        headers: authHeaders,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Cancel failed');
      showToast('Booking cancelled and seats restored.');
      fetchEvents(false);
      fetchBookings();
    } catch (err) {
      showToast(err.message, 'error');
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
      showToast(`Added ${seats} seats (Total: ${data.seats_available})`);
      fetchEvents(false);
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

  // Auth Screen
  if (!token) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-indigo-950 via-slate-900 to-purple-950 flex items-center justify-center p-4">
        {toast && (
          <div
            className={`fixed top-5 right-5 px-4 py-3 rounded-xl shadow-lg text-white text-sm font-medium z-50 ${
              toast.type === 'error' ? 'bg-rose-600' : 'bg-emerald-600'
            }`}
          >
            {toast.message}
          </div>
        )}
        <div className="bg-white/95 backdrop-blur-md w-full max-w-md rounded-2xl shadow-2xl p-8">
          <div className="flex items-center gap-2 text-indigo-600 font-bold text-2xl mb-2">
            <Ticket className="w-7 h-7" />
            <span>Eventic</span>
          </div>
          <p className="text-slate-500 text-sm mb-6">
            Discover concerts, tech summits, sports & live theatre.
          </p>

          <div className="grid grid-cols-2 gap-2 bg-slate-100 p-1 rounded-xl mb-6">
            <button
              type="button"
              onClick={() => setAuthMode('login')}
              className={`py-2 rounded-lg text-sm font-semibold transition ${
                authMode === 'login' ? 'bg-white shadow text-indigo-600' : 'text-slate-600'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => setAuthMode('register')}
              className={`py-2 rounded-lg text-sm font-semibold transition ${
                authMode === 'register' ? 'bg-white shadow text-indigo-600' : 'text-slate-600'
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
                  className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <button
              disabled={loading}
              type="submit"
              className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-2.5 rounded-xl transition shadow-md"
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
                  className="text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 py-2 rounded-lg font-medium"
                >
                  Demo User
                </button>
                <button
                  type="button"
                  onClick={() => setAuthForm({ name: '', email: 'admin@eventic.com', password: 'Admin123!' })}
                  className="text-xs bg-indigo-50 hover:bg-indigo-100 text-indigo-700 py-2 rounded-lg font-medium"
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

  return (
    <div className="min-h-screen bg-slate-50">
      {toast && (
        <div
          className={`fixed top-5 right-5 px-4 py-3 rounded-xl shadow-lg text-white text-sm font-medium z-50 ${
            toast.type === 'error' ? 'bg-rose-600' : 'bg-emerald-600'
          }`}
        >
          {toast.message}
        </div>
      )}

      {/* Top Navbar */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2 text-indigo-600 font-bold text-xl">
            <Ticket className="w-6 h-6" />
            <span>Eventic</span>
          </div>

          <nav className="flex items-center gap-2">
            <button
              onClick={() => setActiveTab('events')}
              className={`px-3.5 py-2 rounded-lg text-sm font-medium transition ${
                activeTab === 'events' ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Upcoming Events
            </button>
            <button
              onClick={() => {
                setActiveTab('bookings');
                fetchBookings();
              }}
              className={`px-3.5 py-2 rounded-lg text-sm font-medium transition ${
                activeTab === 'bookings' ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              My Bookings ({bookings.length})
            </button>
            {user?.role === 'admin' && (
              <button
                onClick={() => setActiveTab('admin')}
                className={`px-3.5 py-2 rounded-lg text-sm font-medium flex items-center gap-1 transition ${
                  activeTab === 'admin' ? 'bg-amber-50 text-amber-800' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <ShieldCheck className="w-4 h-4" />
                Admin Panel
              </button>
            )}
          </nav>

          <div className="flex items-center gap-3">
            <span className="text-xs bg-slate-100 text-slate-700 px-3 py-1.5 rounded-full font-medium hidden sm:inline">
              {user?.email} ({user?.role})
            </span>
            <button
              onClick={handleLogout}
              className="text-slate-500 hover:text-rose-600 p-2 rounded-lg transition"
              title="Logout"
            >
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-8">
        {/* EVENTS TAB */}
        {activeTab === 'events' && (
          <div>
            {/* Search & Filter Bar */}
            <div className="bg-white p-5 rounded-2xl shadow-sm border border-slate-200 mb-8">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                <input
                  type="text"
                  placeholder="Search event name..."
                  value={filters.name}
                  onChange={(e) => setFilters({ ...filters, name: e.target.value })}
                  className="border border-slate-300 rounded-xl px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  placeholder="Venue..."
                  value={filters.venue}
                  onChange={(e) => setFilters({ ...filters, venue: e.target.value })}
                  className="border border-slate-300 rounded-xl px-3 py-2 text-sm"
                />
                <select
                  value={filters.category}
                  onChange={(e) => setFilters({ ...filters, category: e.target.value })}
                  className="border border-slate-300 rounded-xl px-3 py-2 text-sm bg-white"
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
                  className="border border-slate-300 rounded-xl px-3 py-2 text-sm"
                />
                <input
                  type="number"
                  placeholder="Max Price ($)"
                  value={filters.max_price}
                  onChange={(e) => setFilters({ ...filters, max_price: e.target.value })}
                  className="border border-slate-300 rounded-xl px-3 py-2 text-sm"
                />
                <div className="flex gap-2">
                  <button
                    onClick={() => fetchEvents(true)}
                    className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl px-4 py-2 text-sm font-semibold flex items-center justify-center gap-1"
                  >
                    <Search className="w-4 h-4" />
                    Filter
                  </button>
                  <button
                    onClick={() => {
                      setFilters({ name: '', venue: '', category: '', min_price: '', max_price: '' });
                      fetchEvents(false);
                    }}
                    className="px-3 py-2 border border-slate-300 rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-100"
                  >
                    Reset
                  </button>
                </div>
              </div>
            </div>

            {/* Event Cards Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {events.map((ev) => (
                <div
                  key={ev.id}
                  className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 flex flex-col justify-between hover:shadow-md transition"
                >
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700">
                        {ev.category}
                      </span>
                      <span className="text-xs font-mono text-slate-400">{ev.event_code}</span>
                    </div>
                    <h3 className="font-bold text-lg text-slate-900 mb-2">{ev.name}</h3>
                    <div className="space-y-1.5 text-sm text-slate-600 mb-4">
                      <p className="flex items-center gap-2">
                        <MapPin className="w-4 h-4 text-slate-400 shrink-0" />
                        <span>{ev.venue}</span>
                      </p>
                      <p className="flex items-center gap-2">
                        <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
                        <span>{new Date(ev.date_time).toLocaleString()}</span>
                      </p>
                      <p className="flex items-center gap-2">
                        <Users className="w-4 h-4 text-slate-400 shrink-0" />
                        <span className={ev.seats_available > 0 ? 'text-emerald-700 font-medium' : 'text-rose-600 font-semibold'}>
                          {ev.seats_available > 0 ? `${ev.seats_available} seats left` : 'Sold Out'}
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
                    <div>
                      <span className="text-xs text-slate-400 block">Per Ticket</span>
                      <span className="text-xl font-bold text-slate-900">${ev.ticket_price}</span>
                    </div>

                    {ev.seats_available > 0 ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min="1"
                          max={ev.seats_available}
                          value={ticketCounts[ev.id] || 1}
                          onChange={(e) => setTicketCounts({ ...ticketCounts, [ev.id]: e.target.value })}
                          className="w-16 border border-slate-300 rounded-xl px-2.5 py-2 text-sm text-center"
                        />
                        <button
                          onClick={() => handleBookTickets(ev.id)}
                          className="bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold px-4 py-2 rounded-xl transition"
                        >
                          Book
                        </button>
                      </div>
                    ) : (
                      <span className="px-4 py-2 rounded-xl bg-slate-100 text-slate-400 text-sm font-semibold">
                        Unavailable
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* MY BOOKINGS TAB */}
        {activeTab === 'bookings' && (
          <div className="space-y-4">
            <h2 className="text-xl font-bold text-slate-900 mb-4">My Ticket Bookings</h2>
            {bookings.length === 0 ? (
              <div className="bg-white rounded-2xl p-10 text-center border border-slate-200 text-slate-500">
                No bookings yet. Explore upcoming events to reserve your seats!
              </div>
            ) : (
              bookings.map((bk) => (
                <div
                  key={bk.id}
                  className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full ${
                          bk.status === 'confirmed'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-rose-50 text-rose-700'
                        }`}
                      >
                        {bk.status === 'confirmed' ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5" />
                        )}
                        {bk.status.toUpperCase()}
                      </span>
                      <span className="text-xs text-slate-400">
                        Booked {new Date(bk.booked_at).toLocaleString()}
                      </span>
                    </div>
                    <h3 className="font-bold text-lg text-slate-900">
                      {bk.event?.name || `Event #${bk.event_id}`}
                    </h3>
                    <p className="text-sm text-slate-600">
                      {bk.tickets} ticket(s) • Total Paid: <strong>${bk.total_price}</strong>
                    </p>
                  </div>

                  {bk.status === 'confirmed' && (
                    <button
                      onClick={() => handleCancelBooking(bk.id)}
                      className="px-4 py-2 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 text-sm font-semibold transition"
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
            {/* Create Event Form */}
            <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm h-fit">
              <h2 className="font-bold text-lg text-slate-900 mb-4 flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-indigo-600" />
                Create New Event
              </h2>
              <form onSubmit={handleCreateEvent} className="space-y-3">
                <input
                  required
                  placeholder="Event Code (e.g. EVT-209)"
                  value={newEvent.event_code}
                  onChange={(e) => setNewEvent({ ...newEvent, event_code: e.target.value })}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                />
                <input
                  required
                  placeholder="Event Name"
                  value={newEvent.name}
                  onChange={(e) => setNewEvent({ ...newEvent, name: e.target.value })}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                />
                <input
                  required
                  placeholder="Venue"
                  value={newEvent.venue}
                  onChange={(e) => setNewEvent({ ...newEvent, venue: e.target.value })}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                />
                <select
                  value={newEvent.category}
                  onChange={(e) => setNewEvent({ ...newEvent, category: e.target.value })}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm bg-white"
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
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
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
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                  />
                  <input
                    required
                    type="number"
                    min="1"
                    placeholder="Seats"
                    value={newEvent.seats_available}
                    onChange={(e) => setNewEvent({ ...newEvent, seats_available: e.target.value })}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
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

            {/* Manage Existing Events */}
            <div className="lg:col-span-2 space-y-3">
              <h2 className="font-bold text-lg text-slate-900 mb-2">Manage Inventory & Seats</h2>
              {events.map((ev) => (
                <div
                  key={ev.id}
                  className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div>
                    <span className="text-xs font-mono text-slate-400">{ev.event_code}</span>
                    <h3 className="font-bold text-slate-900">{ev.name}</h3>
                    <p className="text-xs text-slate-500">
                      {ev.venue} • ${ev.ticket_price} • <strong>{ev.seats_available}</strong> seats available
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min="1"
                      value={seatTopUps[ev.id] || 10}
                      onChange={(e) => setSeatTopUps({ ...seatTopUps, [ev.id]: e.target.value })}
                      className="w-16 border border-slate-300 rounded-xl px-2 py-1.5 text-sm text-center"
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
                      className="p-2 text-rose-600 hover:bg-rose-50 rounded-xl"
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
      </main>
    </div>
  );
}
