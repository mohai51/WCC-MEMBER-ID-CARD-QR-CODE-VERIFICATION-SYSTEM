require('dotenv').config();
const bcrypt = (() => {
  try {
    return require('bcrypt');
  } catch (_err) {
    return require('bcryptjs');
  }
})();
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const Admin = require('../models/Admin');

async function createInitialAdmin() {
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';

  if (!email || !password) {
    console.error('Error: ADMIN_EMAIL and ADMIN_PASSWORD must be set in .env before running this script.');
    process.exit(1);
  }

  if (password.length < 8) {
    console.error('Error: ADMIN_PASSWORD must be at least 8 characters long.');
    process.exit(1);
  }

  try {
    await connectDB();

    const passwordHash = await bcrypt.hash(password, 12);
    const existing = await Admin.findOne({ email });

    if (existing) {
      existing.passwordHash = passwordHash;
      await existing.save();
      console.log(`Updated password for existing admin: ${email}`);
    } else {
      await Admin.create({
        email,
        passwordHash,
        role: 'admin',
      });
      console.log(`Created initial admin account: ${email}`);
    }
  } catch (err) {
    console.error('Failed to create admin account:', err.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

createInitialAdmin();
