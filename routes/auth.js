const express = require('express');
const jwt = require('jsonwebtoken');
const { supabase, supabaseAdmin } = require('../utils/supabase');
const authMiddleware = require('../middleware/auth');

const router = express.Router();

// ── HELPER: generate JWT ──────────────────────────────────
function signToken(userId) {
  return jwt.sign({ userId }, process.env.JWT_SECRET, { expiresIn: '7d' });
}

// ── POST /api/auth/signup ─────────────────────────────────
router.post('/signup', async (req, res) => {
  try {
    const { email, password, name, firm_name, phone } = req.body;

    if (!email || !password || !name) {
      return res.status(400).json({ success: false, error: 'Email, password, and name are required.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ success: false, error: 'Password must be at least 6 characters.' });
    }

    // Create Supabase Auth user
    const { data: authData, error: authError } = await supabase.auth.signUp({ email, password });

    if (authError) {
      if (authError.message.includes('already registered')) {
        return res.status(409).json({ success: false, error: 'An account with this email already exists.' });
      }
      return res.status(400).json({ success: false, error: authError.message });
    }

    const supabaseUserId = authData.user.id;

    // Insert profile into users table
    const { data: userProfile, error: profileError } = await supabaseAdmin
      .from('users')
      .insert({
        id: supabaseUserId,
        email,
        name,
        firm_name: firm_name || '',
        phone: phone || '',
        plan: 'free',
      })
      .select()
      .single();

    if (profileError) {
      console.error('[Signup] Profile insert error:', profileError.message);
      return res.status(500).json({ success: false, error: 'Account created but profile setup failed.' });
    }

    // Log activity
    await supabaseAdmin.from('activity_log').insert({
      user_id: supabaseUserId,
      action: 'signup',
      description: `${name} created an account`,
    });

    const token = signToken(supabaseUserId);

    return res.status(201).json({
      success: true,
      data: {
        token,
        user: {
          id: userProfile.id,
          email: userProfile.email,
          name: userProfile.name,
          firm_name: userProfile.firm_name,
          plan: userProfile.plan,
        },
      },
    });
  } catch (err) {
    console.error('[POST /auth/signup]', err.message);
    return res.status(500).json({ success: false, error: 'Signup failed. Please try again.' });
  }
});

// ── POST /api/auth/login ──────────────────────────────────
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ success: false, error: 'Email and password are required.' });
    }

    // Authenticate with Supabase
    const { data: authData, error: authError } = await supabase.auth.signInWithPassword({ email, password });

    if (authError) {
      return res.status(401).json({ success: false, error: 'Invalid email or password.' });
    }

    const supabaseUserId = authData.user.id;

    // Fetch user profile
    const { data: userProfile, error: profileError } = await supabaseAdmin
      .from('users')
      .select('id, email, name, firm_name, phone, plan')
      .eq('id', supabaseUserId)
      .single();

    if (profileError || !userProfile) {
      return res.status(404).json({ success: false, error: 'User profile not found.' });
    }

    // Log activity
    await supabaseAdmin.from('activity_log').insert({
      user_id: supabaseUserId,
      action: 'login',
      description: `${userProfile.name} logged in`,
    });

    const token = signToken(supabaseUserId);

    return res.json({
      success: true,
      data: {
        token,
        user: {
          id: userProfile.id,
          email: userProfile.email,
          name: userProfile.name,
          firm_name: userProfile.firm_name,
          phone: userProfile.phone,
          plan: userProfile.plan,
        },
      },
    });
  } catch (err) {
    console.error('[POST /auth/login]', err.message);
    return res.status(500).json({ success: false, error: 'Login failed. Please try again.' });
  }
});

// ── POST /api/auth/logout ─────────────────────────────────
router.post('/logout', authMiddleware, async (req, res) => {
  try {
    await supabaseAdmin.from('activity_log').insert({
      user_id: req.user.id,
      action: 'logout',
      description: `${req.user.name} logged out`,
    });

    return res.json({ success: true, message: 'Logged out successfully.' });
  } catch (err) {
    console.error('[POST /auth/logout]', err.message);
    return res.status(500).json({ success: false, error: 'Logout failed.' });
  }
});

// ── GET /api/auth/me ──────────────────────────────────────
router.get('/me', authMiddleware, async (req, res) => {
  return res.json({ success: true, data: { user: req.user } });
});

module.exports = router;
