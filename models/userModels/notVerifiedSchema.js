import mongoose from "mongoose";

const notVerifiedSchema = new mongoose.Schema({
    firstName: { type: String, required: true },
    lastName: { type: String },
    countryCode: { type: String, default: '+91' },
    phone: { type: String, required: true },
    email: { type: String, required: true, unique: true },
})


const notVerfied = mongoose.model('notVerfied',notVerifiedSchema)

export default notVerfied