
// Shared helpers for enhancement routes:
// uploads, file signature checks, badges, block checks.

import multer from 'multer';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { query } from './db.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));

// --------------------------------------------------
// STORAGE CONFIGURATION
// --------------------------------------------------

// Local:
//   Uses the existing backend/uploads and backend/private_uploads folders.
//
// Vercel:
//   Uses /tmp because /var/task is read-only.
//
// Other hosting:
//   Set UPLOAD_ROOT to a writable directory if required.

const IS_VERCEL = process.env.VERCEL === '1';

const STORAGE_ROOT =
    process.env.UPLOAD_ROOT ||
    (IS_VERCEL ? '/tmp/gaonloop-storage' : HERE);

// Public uploads
export const UPLOAD_DIR = path.join(STORAGE_ROOT, 'uploads');

// Private uploads - never serve these statically
export const PRIVATE_DIR = path.join(STORAGE_ROOT, 'private_uploads');

// Create directories safely
function ensureDirectory(dir) {
    try {
        fs.mkdirSync(dir, { recursive: true });

        // Verify that the directory is writable.
        fs.accessSync(dir, fs.constants.W_OK);
    } catch (error) {
        console.error(`Unable to initialize upload directory: ${dir}`, error);
        throw error;
    }
}

ensureDirectory(UPLOAD_DIR);
ensureDirectory(PRIVATE_DIR);

// --------------------------------------------------
// FILE NAME GENERATOR
// --------------------------------------------------

const rand = (file) =>
    crypto.randomBytes(12).toString('hex') +
    path.extname(file.originalname).toLowerCase();

// --------------------------------------------------
// MULTER ERROR HANDLER
// --------------------------------------------------

const wrap = (middleware) => (req, res, next) => {
    middleware(req, res, (error) => {
        if (error) {
            return res.status(400).json({
                error: error.message
            });
        }

        next();
    });
};

// --------------------------------------------------
// PUBLIC IMAGE UPLOAD
// JPG / PNG / WEBP / GIF - 3 MB
// --------------------------------------------------

export const imageUpload = (field) =>
    wrap(
        multer({
            storage: multer.diskStorage({
                destination: (_req, _file, cb) => {
                    cb(null, UPLOAD_DIR);
                },
                filename: (_req, file, cb) => {
                    cb(null, rand(file));
                }
            }),
            limits: {
                fileSize: 3 * 1024 * 1024
            },
            fileFilter: (_req, file, cb) => {
                const validMime =
                    /^image\/(jpeg|png|webp|gif)$/.test(file.mimetype);

                const validExtension =
                    /\.(jpe?g|png|webp|gif)$/i.test(file.originalname);

                if (validMime && validExtension) {
                    return cb(null, true);
                }

                cb(new Error('Only JPG, PNG, WEBP or GIF images up to 3 MB'));
            }
        }).single(field)
    );

// --------------------------------------------------
// VIDEO UPLOAD
// MP4 / WEBM - 25 MB
// --------------------------------------------------

export const videoUpload = (field) =>
    wrap(
        multer({
            storage: multer.diskStorage({
                destination: (_req, _file, cb) => {
                    cb(null, UPLOAD_DIR);
                },
                filename: (_req, file, cb) => {
                    cb(null, rand(file));
                }
            }),
            limits: {
                fileSize: 25 * 1024 * 1024
            },
            fileFilter: (_req, file, cb) => {
                const validMime =
                    /^video\/(mp4|webm)$/.test(file.mimetype);

                const validExtension =
                    /\.(mp4|webm)$/i.test(file.originalname);

                if (validMime && validExtension) {
                    return cb(null, true);
                }

                cb(new Error('Only MP4 or WEBM video up to 25 MB'));
            }
        }).single(field)
    );

// --------------------------------------------------
// PRIVATE DOCUMENT UPLOAD
// JPG / PNG / PDF - 5 MB
// --------------------------------------------------

export const docUpload = (field) =>
    wrap(
        multer({
            storage: multer.diskStorage({
                destination: (_req, _file, cb) => {
                    cb(null, PRIVATE_DIR);
                },
                filename: (_req, file, cb) => {
                    cb(null, rand(file));
                }
            }),
            limits: {
                fileSize: 5 * 1024 * 1024
            },
            fileFilter: (_req, file, cb) => {
                const validMime =
                    /^(image\/(jpeg|png)|application\/pdf)$/.test(file.mimetype);

                const validExtension =
                    /\.(jpe?g|png|pdf)$/i.test(file.originalname);

                if (validMime && validExtension) {
                    return cb(null, true);
                }

                cb(new Error('Only JPG, PNG or PDF up to 5 MB'));
            }
        }).single(field)
    );

// --------------------------------------------------
// FILE SIGNATURE VALIDATION
// --------------------------------------------------

const SIGS = {
    jpg: [[0xff, 0xd8, 0xff]],
    png: [[0x89, 0x50, 0x4e, 0x47]],
    gif: [[0x47, 0x49, 0x46, 0x38]],
    pdf: [[0x25, 0x50, 0x44, 0x46]],
    webp: [[0x52, 0x49, 0x46, 0x46]],
    mp4: [[0x00, 0x00, 0x00, null, 0x66, 0x74, 0x79, 0x70]],
    webm: [[0x1a, 0x45, 0xdf, 0xa3]]
};

export function hasValidSignature(file) {
    let fd;

    try {
        if (!file?.path || !fs.existsSync(file.path)) {
            return false;
        }

        const ext = path.extname(file.path)
            .slice(1)
            .toLowerCase()
            .replace('jpeg', 'jpg');

        const signatures = SIGS[ext];

        if (!signatures) {
            fs.unlinkSync(file.path);
            return false;
        }

        fd = fs.openSync(file.path, 'r');

        const buf = Buffer.alloc(12);

        const bytesRead = fs.readSync(fd, buf, 0, 12, 0);

        fs.closeSync(fd);
        fd = undefined;

        const ok = signatures.some((sig) =>
            sig.every((byte, index) =>
                byte === null || buf[index] === byte
            )
        );

        if (!ok || bytesRead < 4) {
            fs.unlinkSync(file.path);
            return false;
        }

        // Additional WEBP signature check
        if (ext === 'webp' && buf.toString('ascii', 8, 12) !== 'WEBP') {
            fs.unlinkSync(file.path);
            return false;
        }

        return true;

    } catch (error) {
        console.error('File signature validation error:', error);

        if (file?.path && fs.existsSync(file.path)) {
            try {
                fs.unlinkSync(file.path);
            } catch {
                // Ignore cleanup errors
            }
        }

        return false;

    } finally {
        if (fd !== undefined) {
            try {
                fs.closeSync(fd);
            } catch {
                // Ignore close errors
            }
        }
    }
}

// --------------------------------------------------
// PHONE NUMBER HELPER
// --------------------------------------------------

export const digits10 = (p = '') =>
    String(p).replace(/\D/g, '').slice(-10);

// --------------------------------------------------
// VERIFICATION BADGES
// --------------------------------------------------

export const badgesOf = (u) => ({
    mobile: !!u.PhoneVerified,
    identity: !!u.IdentityVerified,
    provider: !!u.ProviderVerified
});

// --------------------------------------------------
// USER BLOCK CHECK
// --------------------------------------------------

export async function isBlockedBetween(a, b) {
    if (!a || !b) return false;

    const result = await query(
        `SELECT 1 x
         FROM UserBlocks
         WHERE (BlockerId = @a AND BlockedId = @b)
            OR (BlockerId = @b AND BlockedId = @a)`,
        { a, b }
    );

    return result.length > 0;
}

// --------------------------------------------------
// VILLAGE REPRESENTATIVE CHECK
// --------------------------------------------------

export async function isVillageRep(userId, villageName) {
    if (!userId || !villageName) return false;

    const result = await query(
        `SELECT 1 x
         FROM VillageClaims c
         JOIN Listings l ON l.Id = c.ListingId
         WHERE c.UserId = @u
           AND c.Status = 'approved'
           AND l.Type = 'villages'
           AND l.Name = @v`,
        { u: userId, v: villageName }
    );

    return result.length > 0;
}

// --------------------------------------------------
// COMMON HELPERS
// --------------------------------------------------

export const clip = (s, n) =>
    String(s ?? '').trim().slice(0, n);

export const validUrlPath = (u) =>
    /^\/uploads\/[\w.-]+$/.test(String(u || ''));
