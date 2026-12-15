
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import cookieParser from 'cookie-parser'
import morgan from 'morgan'
import path from 'path'

import { env } from './config/env.js'
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js'

import authRoutes from './routes/authRoutes.js'
import donorRoutes from './routes/donorRoutes.js'
import receiverRoutes from './routes/receiverRoutes.js'
import receiverDashboardRoutes from './routes/receiverDashboardRoutes.js'
import volunteerRoutes from './routes/volunteerRoutes.js'
import notificationRoutes from './routes/notificationRoutes.js'
import mapsRoutes from './routes/mapsRoutes.js'
import adminRoutes from './routes/adminRoutes.js'

const app = express()
app.set('trust proxy', 1)

// --- CORS configuration --------------------------------------------------

// Allowed frontend origins
const allowedOrigins = [
  'https://food-waste-management-eight-tau.vercel.app',
  'https://food-share.vercel.app',

  // Include environment-configured frontend origin
  ...(env.CORS_ORIGIN || '')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean)
]

// Remove duplicate origins
const uniqueOrigins = [...new Set(allowedOrigins)]

const corsOptions = {
  origin: (origin, callback) => {
    // Allow requests without an Origin header (e.g. server-to-server)
    if (!origin || uniqueOrigins.includes(origin)) {
      return callback(null, true)
    }

    console.error(`CORS blocked origin: ${origin}`)
    return callback(new Error('Not allowed by CORS'))
  },

  credentials: true,

  methods: [
    'GET',
    'POST',
    'PUT',
    'PATCH',
    'DELETE',
    'OPTIONS'
  ],

  allowedHeaders: [
    'Content-Type',
    'Authorization'
  ]
}

// --- Security & core middleware -------------------------------------------

app.use(
  helmet({
    crossOriginResourcePolicy: {
      policy: 'cross-origin'
    }
  })
)

app.use(cors(corsOptions))

app.use(express.json({ limit: '1mb' }))
app.use(express.urlencoded({ extended: true, limit: '1mb' }))
app.use(cookieParser())

if (env.NODE_ENV !== 'production') {
  app.use(morgan('dev'))
}

// --- Serve uploaded verification documents -------------------------------

app.use(
  '/uploads',
  express.static(path.resolve(process.cwd(), 'uploads'), {
    setHeaders: (res) => {
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin')
    }
  })
)

// --- Health check ---------------------------------------------------------

app.get('/api/health', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'FoodBridge API is running.'
  })
})

// --- Routes ---------------------------------------------------------------

app.use('/api/auth', authRoutes)
app.use('/api/donors', donorRoutes)
app.use('/api/receivers', receiverRoutes)
app.use('/api/receiver', receiverDashboardRoutes)
app.use('/api/volunteers', volunteerRoutes)
app.use('/api/notifications', notificationRoutes)
app.use('/api/maps', mapsRoutes)
app.use('/api/admin', adminRoutes)

// --- 404 + centralized error handler -------------------------------------

app.use(notFoundHandler)
app.use(errorHandler)

export default app
