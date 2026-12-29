import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import mongoose from "mongoose";

import User from "./models/userModels/user_model.js";
import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getMessaging } from "firebase-admin/messaging";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Firebase service account is read from environment variables only.
// Set FIREBASE_SERVICE_ACCOUNT_BASE64 (base64 of the service account JSON, preferred),
// or FIREBASE_SERVICE_ACCOUNT (the raw JSON string).
function loadFirebaseServiceAccount() {
    const b64 = process.env.FIREBASE_SERVICE_ACCOUNT_BASE64;
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (!b64 && !raw) {
        throw new Error(
            "Firebase service account not configured. Set FIREBASE_SERVICE_ACCOUNT_BASE64 or FIREBASE_SERVICE_ACCOUNT in the environment."
        );
    }
    const json = b64 ? Buffer.from(b64, "base64").toString("utf8") : raw;
    return JSON.parse(json);
}

export function getFirebaseMessaging() {
    let app;

    if (getApps().length > 0) {
        app = getApps()[0];
    } else {
        app = initializeApp({ credential: cert(loadFirebaseServiceAccount()) });
    }

    return getMessaging(app);
}

/* ============================================================
   HELPERS
   ============================================================ */

const extractTokens = (users) => [
    ...new Set(
        users
            .flatMap((user) =>
                (user.fcmTokens || []).map((item) =>
                    typeof item === "string" ? item : item?.token
                )
            )
            .filter(Boolean)
    ),
];

const INVALID_TOKEN_CODES = [
    "messaging/registration-token-not-registered",
    "messaging/invalid-registration-token",
];

// Shared sender: batches of 500, string-only data, removes dead tokens
async function sendToTokens(tokens, { title, body, data = {} }) {
    if (!tokens.length) {
        console.log("No registered FCM device tokens found.");
        return { successCount: 0, failureCount: 0 };
    }

    const messaging = getFirebaseMessaging();

    const stringData = Object.fromEntries(
        Object.entries(data).map(([k, v]) => [k, String(v ?? "")])
    );

    let successCount = 0;
    let failureCount = 0;
    const invalidTokens = [];

    for (let i = 0; i < tokens.length; i += 500) {
        const batch = tokens.slice(i, i + 500);

        const response = await messaging.sendEachForMulticast({
            tokens: batch,
            notification: { title, body },
            data: stringData,
            android: {
                priority: "high",
                notification: { channelId: "default" },
            },
            apns: { payload: { aps: { sound: "default" } } },
        });

        successCount += response.successCount;
        failureCount += response.failureCount;

        response.responses.forEach((r, idx) => {
            if (!r.success && INVALID_TOKEN_CODES.includes(r.error?.code)) {
                invalidTokens.push(batch[idx]);
            }
        });
    }

    if (invalidTokens.length) {
        // tokens may be stored as plain strings or { token } objects
        await User.collection.updateMany(
            {},
            { $pull: { fcmTokens: { $in: invalidTokens } } }
        );
        await User.collection.updateMany(
            {},
            { $pull: { fcmTokens: { token: { $in: invalidTokens } } } }
        );
    }

    return { successCount, failureCount };
}

/* ============================================================
   1. GOLD RATE (broadcast to every user with a token)
   ============================================================ */


export default async function notifyRate(k22, k18) {
    try {
        const messaging = getFirebaseMessaging();

        const messageId = await messaging.send({
            topic: "gold_rates",
            notification: {
                title: "Today's Gold Rate",
                body: `22K Gold: ₹${k22}/gram\n18K Gold: ₹${k18}/gram`,
            },
            data: {
                type: "gold_rate_updated",
                k22: String(k22),
                k18: String(k18),
            },
            android: {
                priority: "high",
                notification: {
                    channelId: "default",
                },
            },
            apns: {
                payload: {
                    aps: {
                        sound: "default",
                    },
                },
            },
        });

        console.log("Gold-rate topic notification sent:", messageId);

        return { successCount: 1, failureCount: 0 };
    } catch (error) {
        console.error("Gold-rate notification error:", error);
        throw error;
    }
}

/* ============================================================
   2. ORDER STATUS (only the order's owner)
   ============================================================ */

const normalizeStatus = (s) =>
    String(s ?? "").trim().toUpperCase().replace(/[\s-]+/g, "_");

const ORDER_STATUS_MESSAGES = {
    // ready-to-ship
    NEW: (id) => `Your order #${id} has been placed successfully.`,
    PROCESSING: (id) => `Your order #${id} is now being processed.`,
    SHIPPED: (id) => `Your order #${id} is out for delivery.`,
    DELIVERED: (id) => `Your order #${id} has been delivered. Enjoy your jewellery!`,
    CANCELLED: (id) => `Your order #${id} has been cancelled.`,

    // made-to-order (align keys with MTO_STATUSES values if they differ)
    NEW_ORDER_PLACED: (id) => `Your order #${id} has been placed successfully.`,
    "50%_ADVANCE_PAID": (id) => `We've received your 50% advance for order #${id}.`,
    ADVANCE_PAID: (id) => `We've received your advance for order #${id}.`,
    PRODUCT_READY: (id) => `Great news! Your jewellery for order #${id} is ready.`,
    FULL_PAYMENT_RECEIVED: (id) => `Full payment received for order #${id}. Thank you!`,
    OUT_FOR_DELIVERY: (id) => `Your order #${id} is out for delivery.`,
};

export async function notifyOrderStatus(order, status) {
    try {
        const buildBody = ORDER_STATUS_MESSAGES[normalizeStatus(status)];

        // owner may be populated (object) or a plain id
        const ownerRaw = order?.userId?._id ?? order?.userId;

        if (!ownerRaw || !buildBody) return; // unknown status -> no push

        const ownerId = mongoose.Types.ObjectId.isValid(ownerRaw)
            ? new mongoose.Types.ObjectId(ownerRaw)
            : ownerRaw;

        const user = await User.collection.findOne({ _id: ownerId });
        const tokens = extractTokens(user ? [user] : []);

        const result = await sendToTokens(tokens, {
            title: "Pavithra Jewels - Order Update",
            body: buildBody(order._id),
            data: {
                type: "order_status",
                orderId: order._id,
                status: normalizeStatus(status),
            },
        });

        console.log(
            `Order #${order._id} (${status}) push: ${result.successCount} successful, ${result.failureCount} failed.`
        );
    } catch (error) {
        // a push failure must never break the order update
        console.error("Order-status notification error:", error.message);
    }
}