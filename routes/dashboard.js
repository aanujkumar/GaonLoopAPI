// My Activity: one summary call for the dashboard + my reviews
import { Router } from 'express';
import { query } from '../db.js';
import { h, requireAuth } from '../middleware/auth.js';

const r = Router();
r.get('/me/summary', requireAuth, h(async (req, res) => {
  const [s] = await query(`SELECT
    (SELECT COUNT(*) FROM Listings WHERE CreatedBy=@u AND Type IN ('directory','agriculture')) services,
    (SELECT COUNT(*) FROM Listings WHERE CreatedBy=@u AND Type='marketplace') sales,
    (SELECT COUNT(*) FROM Listings WHERE CreatedBy=@u AND Type='help') requirements,
    (SELECT COUNT(*) FROM Listings WHERE CreatedBy=@u AND Type NOT IN ('directory','agriculture','marketplace','help')) otherListings,
    (SELECT COUNT(*) FROM Bookings WHERE RequesterId=@u) bookingsSent,
    (SELECT COUNT(*) FROM Bookings WHERE ProviderId=@u AND Status='pending') bookingsPending,
    (SELECT COUNT(*) FROM Posts WHERE UserId=@u) posts,
    (SELECT COUNT(*) FROM ListingReviews WHERE UserId=@u) reviews,
    (SELECT COUNT(*) FROM SavedItems WHERE UserId=@u) savedListings,
    (SELECT COUNT(*) FROM PostSaves WHERE UserId=@u) savedPosts,
    (SELECT COUNT(*) FROM Complaints WHERE UserId=@u) complaints,
    (SELECT COUNT(*) FROM Responses s JOIN Listings l ON l.Id=s.ListingId WHERE l.CreatedBy=@u AND s.Status='pending') requestsPending,
    (SELECT COUNT(*) FROM Notifications WHERE UserId=@u AND IsRead=0) unread`, { u: req.user.id });
  res.json(s);
}));
r.get('/me/reviews', requireAuth, h(async (req, res) => res.json(await query(`SELECT v.Id id, v.ListingId listingId, l.Name listingName, v.Overall overall, v.Body body, v.VerifiedInteraction verified, v.Status status, v.CreatedAt createdAt
  FROM ListingReviews v JOIN Listings l ON l.Id=v.ListingId WHERE v.UserId=@u ORDER BY v.Id DESC`, { u: req.user.id }))));
export default r;
