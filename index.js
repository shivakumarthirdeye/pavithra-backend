import express from 'express';
import connectDB from './config/db.js';
import dotenv from 'dotenv';
import cors from 'cors'
import fileUpload from "express-fileupload";
import morgan from 'morgan';
import { middleError } from './middleware/error.js';
import userRoutes from './routes/userRoutes.js'
import adminRoutes from './routes/adminRoutes.js'
import commonRoutes from './routes/commonRoutes.js'
import { wss } from './config/websocket.js'
import { userBankTransferRoutes, adminBankTransferRoutes } from './routes/bankTransferRoutes.js'
import http from 'http'
import compression from "compression";


dotenv.config();

const app = express();


// Needed so rate limiting sees each user's real IP when running behind
// Nginx / a load balancer / a hosting proxy. Without it, all users share
// one IP and the OTP IP limiter blocks everyone after 10 requests.
app.set('trust proxy', 1);

const server = http.createServer(app);
// Connect to MongoDB
connectDB();

// Middleware
app.use(cors())

// gzip/brotli-style compression for all JSON responses.
// MUST be before the routes. (It was imported before but never enabled.)
app.use(compression());

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(morgan("dev"))
app.use(fileUpload())


// Routes
app.get('/', (req, res) => {
  res.send('Backend is running!');
});
app.use('/api/admin/bank-transfer', adminBankTransferRoutes)
app.use('/api/user/bank-transfer', userBankTransferRoutes)
//admin routes
app.use('/api/admin', adminRoutes);

//user routes
app.use('/api/user', userRoutes)

//common routes
app.use('/api/common', commonRoutes)

app.use(middleError)

const PORT = process.env.PORT || 4000;
server.on('upgrade', (request, socket, head) => {
  wss.handleUpgrade(request, socket, head, (ws) => {
    wss.emit('connection', ws, request);
  });
});


server.listen(PORT, '0.0.0.0', () => {
  console.log(`running port ${PORT}`);
});