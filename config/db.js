const mongoose = require('mongoose');

let cached = global._wccMongooseCache;
if (!cached) {
  cached = global._wccMongooseCache = { conn: null, promise: null };
}

async function connectDB() {
  const uri = (process.env.MONGODB_URI || '').trim();
  if (!uri || uri.includes('<cluster-url>') || uri.includes('<username>')) {
    throw new Error('MONGODB_URI is not configured with a valid MongoDB Atlas cluster URL.');
  }

  if (cached.conn && mongoose.connection.readyState === 1) {
    return cached.conn;
  }

  if (!cached.promise) {
    cached.promise = mongoose
      .connect(uri, {
        serverSelectionTimeoutMS: process.env.VERCEL ? 5000 : 10000,
      })
      .then((mongooseInstance) => {
        console.log('Connected to MongoDB');
        return mongooseInstance;
      })
      .catch((err) => {
        cached.promise = null;
        throw err;
      });
  }

  cached.conn = await cached.promise;
  return cached.conn;
}

module.exports = connectDB;
