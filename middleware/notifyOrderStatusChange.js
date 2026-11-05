import Order from "../models/commonModel/orderModel.js";
import { notifyOrderStatus } from "../<your-notification-file>.js"; // the file with notifyRate

// Snapshot of every product's latest status, e.g. "NEW|PROCESSING"
const statusSnapshot = (order) =>
    (order?.products || [])
        .map((product) => {
            const s = product?.status;
            return Array.isArray(s) ? s.at(-1)?.name ?? "" : s ?? "";
        })
        .join("|");

export default async function notifyOnStatusChange(req, res, next) {
    let before = "";

    try {
        const existing = await Order.findById(req.params.id).lean();
        before = statusSnapshot(existing);
    } catch (error) {
        console.error("Order status snapshot error:", error.message);
        return next(); // never block the real update
    }

    // runs after the original controller has sent its response
    res.once("finish", async () => {
        try {
            if (res.statusCode !== 200) return;

            const updated = await Order.findById(req.params.id).lean();
            if (!updated || statusSnapshot(updated) === before) return; // nothing changed

            await notifyOrderStatus(updated, req.body?.status);
        } catch (error) {
            console.error("Order status notify error:", error.message);
        }
    });

    next();
}