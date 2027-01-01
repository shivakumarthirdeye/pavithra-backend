// [SERVER] server.js (or index.js / app.js)
import express from 'express';
import connectDB from './config/db.js';
import dotenv from 'dotenv';
import cors from 'cors';
import fileUpload from "express-fileupload";
import morgan from 'morgan';
import { middleError } from './middleware/error.js';
import userRoutes from './routes/userRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import commonRoutes from './routes/commonRoutes.js';
import { wss } from './config/websocket.js';
import { userBankTransferRoutes, adminBankTransferRoutes } from './routes/bankTransferRoutes.js';
import http from 'http';

dotenv.config();

const app = express();

// Needed so rate limiting sees each user's real IP when running behind
// Nginx / a load balancer / a hosting proxy.
app.set('trust proxy', 1);

const server = http.createServer(app);

// Connect to MongoDB
connectDB();

// ==================== CORS CONFIGURATION ====================
const allowedOrigins = [
  "https://pavithra-website.vercel.app",
  "https://pavithra-dashboard.vercel.app",
  "https://pavithra-admin-dashboard.vercel.app",
  "https://pavithra.delicod.com",
  "https://www.pavithra.delicod.com",

  // Custom domain variants — website
  "https://pavithrajewels.com",
  "https://www.pavithrajewels.com",
  "http://pavithrajewels.com",
  "http://www.pavithrajewels.com",

  // Custom domain variants — admin
  "https://admin.pavithrajewels.com",
  "http://admin.pavithrajewels.com",

  // Local development
  "http://localhost:3000",
  "http://localhost:5173",
  "http://127.0.0.1:3000",
  "http://127.0.0.1:5173"
];
const corsOptions = {
  origin: function (origin, callback) {
    // Allow requests with no origin (curl, mobile apps, server-to-server)
    if (!origin) return callback(null, true);

    const cleanOrigin = origin.replace(/\/$/, "");

    if (
      allowedOrigins.includes(cleanOrigin) ||
      /^https:\/\/pavithra-website.*\.vercel\.app$/.test(cleanOrigin) ||
      /^https:\/\/pavithra-dashboard.*\.vercel\.app$/.test(cleanOrigin)
    ) {
      return callback(null, true);
    }

    console.warn(`Blocked by CORS: ${origin}`);
    return callback(new Error("Not allowed by CORS"));
  },
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: [
    "Content-Type",
    "Authorization",
    "X-Requested-With",
    "Accept",
    "Origin",
    "Cache-Control",
    "Pragma"
  ],
  exposedHeaders: ["Content-Length", "ETag"],
  credentials: true,
  optionsSuccessStatus: 204
};

// Apply CORS to all routes & handle preflight
app.use(cors(corsOptions));
app.options("*", cors(corsOptions));
// ============================================================

// Middleware
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true, limit: "50mb" }));
app.use(morgan("dev"));
app.use(fileUpload({
  useTempFiles: false,
  limits: { fileSize: 50 * 1024 * 1024 } // 50MB
}));

// Health / Root Route
app.get('/', (req, res) => {
  res.send('Backend is running!');
});

// Routes
app.use('/api/admin/bank-transfer', adminBankTransferRoutes);
app.use('/api/user/bank-transfer', userBankTransferRoutes);

// Admin routes
app.use('/api/admin', adminRoutes);

// User routes
app.use('/api/user', userRoutes);

// Common routes
app.use('/api/common', commonRoutes);

// Error handling middleware
app.use(middleError);

const PORT = process.env.PORT || 4000;

server.on('upgrade', (request, socket, head) => {
  wss.handleUpgrade(request, socket, head, (ws) => {
    wss.emit('connection', ws, request);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`running port ${PORT}`);
});