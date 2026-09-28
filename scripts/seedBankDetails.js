// [SERVER] /Users/personal/Desktop/pavithra-server/pavithra-backend/scripts/seedBankDetails.js
import mongoose from "mongoose";
import dotenv from "dotenv";
import Setting from "../models/commonModel/settingModel.js";

dotenv.config();

const bankDetails = {
    bankName: "HDFC Bank",
    branch: "Basaveshwaranagar, Bangalore, Karnataka",
    accountName: "PAVITHRA JEWELS",
    accountNumber: "50200012508219",
    ifsc: "HDFC0000361",
    swift: "HDFCINBB",
};

try {
    await mongoose.connect(process.env.DB_URL);
    const doc = await Setting.findOneAndUpdate(
        { key: "bankDetails" },
        { $setOnInsert: { value: bankDetails } },
        { upsert: true, new: true }
    );
    console.log("Bank details in DB:", doc.value);
} catch (err) {
    console.error("Seeding failed:", err.message);
    process.exitCode = 1;
} finally {
    await mongoose.disconnect();
}