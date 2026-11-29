// Structured extras for listings (category, price, availability, images, requirement fields). Table: ListingExtra + ListingImages.
import { query } from './db.js';
import { EXTRA_TYPES, PRICE_UNITS, AVAILABILITY, CONDITIONS, CONTACT_PREFS } from './catalog.js';
import { clip, validUrlPath } from './lib.js';

const num = (v) => (v === '' || v == null ? null : Number(v));

// Returns { error } or { extra, images }. extra=null means "caller sent nothing about extras".
export function parseExtra(body, type) {
  if (body.extra === undefined && body.images === undefined) return { extra: null, images: null };
  const x = body.extra || {}, tax = EXTRA_TYPES[type];
  const out = { category: clip(x.category, 60) || null, subcategory: clip(x.subcategory, 60) || null, description: clip(x.description, 2000) || null,
    price: num(x.price), priceUnit: clip(x.priceUnit, 30) || null, availability: x.availability || null, condition: x.condition || null,
    bookingMode: x.bookingMode || null, budget: num(x.budget), neededBy: x.neededBy ? new Date(x.neededBy) : null, contactPref: x.contactPref || null };
  if (out.category && (!tax || !tax[out.category])) return { error: 'Unknown category for this type' };
  if (out.subcategory && tax?.[out.category] && tax[out.category].sub.length && !tax[out.category].sub.includes(out.subcategory)) return { error: 'Unknown subcategory' };
  for (const k of ['price', 'budget']) if (out[k] != null && (Number.isNaN(out[k]) || out[k] < 0 || out[k] > 1e9)) return { error: 'Enter a valid amount' };
  if (out.priceUnit && !PRICE_UNITS.includes(out.priceUnit)) return { error: 'Unknown price unit' };
  if (out.availability && !(AVAILABILITY.concat('sold')).includes(out.availability)) return { error: 'Unknown availability' };
  if (out.condition && !CONDITIONS.includes(out.condition)) return { error: 'Unknown condition' };
  if (out.bookingMode && !['booking', 'contact'].includes(out.bookingMode)) return { error: 'Unknown booking mode' };
  if (out.contactPref && !CONTACT_PREFS.includes(out.contactPref)) return { error: 'Unknown contact preference' };
  if (out.neededBy && Number.isNaN(out.neededBy.getTime())) return { error: 'Enter a valid date and time' };
  let images = null;
  if (body.images !== undefined) {
    images = (Array.isArray(body.images) ? body.images : []).filter(validUrlPath).slice(0, 6);
  }
  return { extra: out, images };
}

// Upsert extras. Also called with null to just refresh "last updated" when an owner edits a listing.
export async function saveExtra(listingId, parsed) {
  const x = parsed?.extra;
  if (x) {
    await query(`IF EXISTS (SELECT 1 FROM ListingExtra WHERE ListingId=@id)
      UPDATE ListingExtra SET Category=@category,Subcategory=@subcategory,Description=@description,Price=@price,PriceUnit=@priceUnit,Availability=@availability,
        ItemCondition=@condition,BookingMode=@bookingMode,Budget=@budget,NeededBy=@neededBy,ContactPref=@contactPref,UpdatedAt=SYSUTCDATETIME() WHERE ListingId=@id
      ELSE INSERT INTO ListingExtra(ListingId,Category,Subcategory,Description,Price,PriceUnit,Availability,ItemCondition,BookingMode,Budget,NeededBy,ContactPref)
        VALUES(@id,@category,@subcategory,@description,@price,@priceUnit,@availability,@condition,@bookingMode,@budget,@neededBy,@contactPref)`, { id: listingId, ...x });
  } else {
    await query(`IF EXISTS (SELECT 1 FROM ListingExtra WHERE ListingId=@id) UPDATE ListingExtra SET UpdatedAt=SYSUTCDATETIME() WHERE ListingId=@id
      ELSE INSERT INTO ListingExtra(ListingId) VALUES(@id)`, { id: listingId });
  }
  if (parsed?.images) {
    await query('DELETE FROM ListingImages WHERE ListingId=@id', { id: listingId });
    for (const [i, url] of parsed.images.entries()) await query('INSERT INTO ListingImages(ListingId,Url,SortOrder) VALUES(@id,@u,@o)', { id: listingId, u: url, o: i });
  }
}
