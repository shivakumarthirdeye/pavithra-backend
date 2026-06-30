import mongoose, { Schema, model } from "mongoose";


const admin = new Schema({
    email: {
        type: String,
        required: true
    },

    password: {
        type: String
    },
    recoveryEmail: {
        type: String
    },
    name: {
        type: String
    },
    countryCode: {
        type: String,
        default:'+91'
    },
    phone: {
        type: String
    },

    profileImg: {
        type: String
    },

    resetPasswordToken: {
        type: String
    },
    resetPasswordExpires: {
        type: Date,
    },
}, { timestamps: true })



const Admin = mongoose.model('Admin', admin)
export default Admin;