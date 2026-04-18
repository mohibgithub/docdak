const jwt = require('jsonwebtoken');
const { supabaseAdmin } = require('../utils/supabase');

/**
 * Middleware — verify JWT and attach user to req.user
 */
async function authMiddleware(req, res, next) {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ success: false, error: 'No token provided. Please log in.' });
    }

    const token = authHeader.split(' ')[1];

    // Verify JWT
    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (err) {
      if (err.name === 'TokenExpiredError') {
        return res.status(401).json({ success: false, error: 'Session expired. Please log in again.' });
      }
      return res.status(401).json({ success: false, error: 'Invalid token. Please log in.' });
    }

    // Fetch user from DB to ensure they still exist
    const { data: user, error } = await supabaseAdmin
      .from('users')
      .select('id, email, name, firm_name, phone, plan')
      .eq('id', decoded.userId)
      .single();

    if (error || !user) {
      return res.status(401).json({ success: false, error: 'User not found. Please log in again.' });
    }

    req.user = user;
    next();
  } catch (err) {
    console.error('[Auth Middleware]', err.message);
    return res.status(500).json({ success: false, error: 'Authentication error.' });
  }
}

module.exports = authMiddleware;
