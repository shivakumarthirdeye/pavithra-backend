import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

import User from "./models/userModels/user_model.js";
import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getMessaging } from "firebase-admin/messaging";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const serviceAccountPath = path.join(
    __dirname,
    "config",
    "firebase-service-account.json"
);

export function getFirebaseMessaging() {
    if (!fs.existsSync(serviceAccountPath)) {
        throw new Error(
            "Firebase service account not found at config/firebase-service-account.json"
        );
    }

    let app;

    if (getApps().length > 0) {
        app = getApps()[0];
    } else {
        const serviceAccount = JSON.parse(
            fs.readFileSync(serviceAccountPath, "utf8")
        );

        app = initializeApp({
            credential: cert(serviceAccount),
        });
    }

    return getMessaging(app);
}

export default async function notifyRate(k22, k18) {
    try {
        const users = await User.collection
            .find({ "fcmTokens.0": { $exists: true } })
            .toArray();

        const tokens = [
            ...new Set(
                users.flatMap(user =>
                    (user.fcmTokens || []).map(item =>
                        typeof item === "string" ? item : item.token
                    )
                ).filter(Boolean)
            ),
        ];

        if (!tokens.length) {
            console.log("No registered FCM device tokens found.");
            return;
        }

        const messaging = getFirebaseMessaging();

        for (let i = 0; i < tokens.length; i += 500) {
            const batch = tokens.slice(i, i + 500);

            const response = await messaging.sendEachForMulticast({
                tokens: batch,
                notification: {
                    title: "Pavithra Jewels - Gold Rate Updated",
                    body: `22K Gold: ₹${k22} | 18K Gold: ₹${k18}`,
                },
                data: {
                    type: "gold_rate_updated",
                    k22: String(k22 ?? ""),
                    k18: String(k18 ?? ""),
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

            console.log(
                `Gold-rate push: ${response.successCount} successful, ${response.failureCount} failed.`
            );
        }
    } catch (error) {
        console.error("Gold-rate notification error:", error.message);
        throw error;
    }
}