import express from "express";
import { isUser, isAdmin } from "../middleware/auth.js";
import {
    getBankDetails,
    updateBankDetails,
    createBankTransferOrder,
    resubmitBankTransfer,
    getMyBankTransferOrders,
    adminListBankTransfers,
    adminVerifyBankTransfer,
    adminRejectBankTransfer,
} from "../controller/commonController/bankTransferController.js";

/*
 * NEW FILE: pavithra-backend/routes/bankTransferRoutes.js
 * Mounted in index.js as:
 *   /api/user/bank-transfer   -> userBankTransferRoutes
 *   /api/admin/bank-transfer  -> adminBankTransferRoutes
 */

// ---------- App (user) ----------
export const userBankTransferRoutes = express.Router();

userBankTransferRoutes.get("/details", isUser, getBankDetails);
userBankTransferRoutes.post("/orders", isUser, createBankTransferOrder);
userBankTransferRoutes.get("/orders", isUser, getMyBankTransferOrders);
userBankTransferRoutes.patch("/orders/:id/resubmit", isUser, resubmitBankTransfer);

// ---------- Admin ----------
export const adminBankTransferRoutes = express.Router();

adminBankTransferRoutes.get("/details", isAdmin, getBankDetails);
adminBankTransferRoutes.put("/details", isAdmin, updateBankDetails);
adminBankTransferRoutes.get("/orders", isAdmin, adminListBankTransfers);
adminBankTransferRoutes.patch("/orders/:id/verify", isAdmin, adminVerifyBankTransfer);
adminBankTransferRoutes.patch("/orders/:id/reject", isAdmin, adminRejectBankTransfer);