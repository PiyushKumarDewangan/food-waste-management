import dns from 'dns'
import mongoose from 'mongoose'
import { env } from './env.js'
import { logger } from '../utils/logger.js'

// Ensure reliable DNS SRV resolution for MongoDB Atlas clusters across Windows and local network providers
try {
  dns.setServers(['8.8.8.8', '1.1.1.1'])
} catch (dnsErr) {
  logger.warn('Could not set custom DNS servers:', dnsErr.message)
}

export async function connectDB() {
  try {
    const conn = await mongoose.connect(env.MONGODB_URI, {
      family: 4,
      serverSelectionTimeoutMS: 15000,
      connectTimeoutMS: 15000,
      socketTimeoutMS: 45000,
    })
    logger.info(`MongoDB connected: ${conn.connection.host}/${conn.connection.name}`)
  } catch (error) {
    logger.error('MongoDB connection failed:', error.message)
    // Retry once after 3 seconds with public DNS fallback
    setTimeout(async () => {
      try {
        try {
          dns.setServers(['8.8.8.8', '1.1.1.1'])
        } catch {
          // ignore
        }
        const retryConn = await mongoose.connect(env.MONGODB_URI, {
          family: 4,
          serverSelectionTimeoutMS: 15000,
          connectTimeoutMS: 15000,
          socketTimeoutMS: 45000,
        })
        logger.info(`MongoDB re-connected: ${retryConn.connection.host}/${retryConn.connection.name}`)
      } catch (err) {
        logger.error('MongoDB retry connection failed:', err.message)
      }
    }, 3000)
  }
}

mongoose.connection.on('disconnected', () => {
  logger.warn('MongoDB disconnected')
})

export default connectDB