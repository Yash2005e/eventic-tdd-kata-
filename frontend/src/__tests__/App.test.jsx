import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import App from '../App';

// Helper to create a valid-looking base64 JWT payload
function makeToken(payload) {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = btoa(JSON.stringify(payload));
  return `${header}.${body}.sig`;
}

describe('Eventic Frontend App', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('renders Sign In screen and allows toggling to Create Account', () => {
    render(<App />);
    expect(screen.getByText(/Discover concerts, tech summits, sports & live theatre/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Create Account/i }));
    expect(screen.getByPlaceholderText(/Yash Patil/i)).toBeInTheDocument();
  });

  it('logs in via Demo User and books tickets on an upcoming event', async () => {
    const fakeToken = makeToken({ sub: '2', email: 'user@eventic.com', role: 'user' });
    const sampleEvent = {
      id: 1,
      event_code: 'EVT-TEST-1',
      name: 'Indie Acoustic Night',
      venue: 'Pune Amphitheatre',
      category: 'concert',
      date_time: new Date(Date.now() + 86400000 * 5).toISOString(),
      ticket_price: 50,
      seats_available: 12,
    };

    const fetchMock = vi.fn((url, options) => {
      if (url.endsWith('/api/auth/login')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ access_token: fakeToken, token_type: 'bearer' }),
        });
      }
      if (url.endsWith('/api/events')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve([sampleEvent]),
        });
      }
      if (url.endsWith('/api/bookings/me')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve([]),
        });
      }
      if (url.endsWith('/api/events/1/book') && options?.method === 'POST') {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              id: 101,
              event_id: 1,
              tickets: 2,
              total_price: 100,
              status: 'confirmed',
              booked_at: new Date().toISOString(),
            }),
        });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve([]) });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Demo User/i }));
    const signInButtons = screen.getAllByRole('button', { name: /^Sign In$/i });
    fireEvent.click(signInButtons[signInButtons.length - 1]);

    await waitFor(() => {
      expect(screen.getByText(/Indie Acoustic Night/i)).toBeInTheDocument();
    });

    const spinbuttons = screen.getAllByRole('spinbutton');
    const qtyInput = spinbuttons[spinbuttons.length - 1];
    fireEvent.change(qtyInput, { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: /^Book$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Booked 2 ticket\(s\) for \$100!/i)).toBeInTheDocument();
    });
  });
});
