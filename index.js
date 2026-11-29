import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { initDb } from './init.js';
import { attachUser } from './middleware/auth.js';
import authRoutes from './routes/auth.js';
import listingRoutes from './routes/listings.js';
import socialRoutes from './routes/social.js';
import miscRoutes, { UPLOAD_DIR } from './routes/misc.js';
// ---- enhancement modules (migration 001) ----
import profileRoutes from './routes/profile.js';
import serviceRoutes from './routes/services.js';
import reviewRoutes from './routes/reviews.js';
import bookingRoutes from './routes/bookings.js';
import villageRoutes from './routes/villages.js';
import communityRoutes from './routes/community.js';
import complaintRoutes from './routes/complaints.js';
import farmerRoutes from './routes/farmer.js';
import dashboardRoutes from './routes/dashboard.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use('/uploads', express.static(UPLOAD_DIR));
app.use('/api', attachUser);
app.get('/api/health', (_q, res) => res.json({ ok: true }));
app.use('/api/auth', authRoutes);
app.use('/api/listings', listingRoutes);
app.use('/api', socialRoutes);
app.use('/api', miscRoutes);
for (const rt of [profileRoutes, serviceRoutes, reviewRoutes, bookingRoutes, villageRoutes, communityRoutes, complaintRoutes, farmerRoutes, dashboardRoutes]) app.use('/api', rt);
app.use((err, _req, res, _next) => { console.error(err); res.status(500).json({ error: err.message || 'Server error' }); });

const port = process.env.PORT || 5000;
initDb().then(() => app.listen(port, () => console.log(`GaonLoop API running on http://localhost:${port}`)))
  .catch((e) => { console.error('\nDatabase setup failed:', e.message, '\nCheck DB_CONNECTION in server/.env and that SQL Server (TCP/IP, SQL login) is running.'); process.exit(1); });
