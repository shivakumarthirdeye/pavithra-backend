import mongoose from 'mongoose';

const addressSchema = new mongoose.Schema({
    firstName: { type: String },
    lastName: { type: String },
    country: { type: String },
    streetAddress: { type: String },
    landmark: { type: String },
    unit: { type: String },
    city: { type: String },
    state: { type: String },
    pincode: { type: Number },
    phone: { type: String },
    email: { type: String }
});

const userSchema = new mongoose.Schema({
    firstName: { type: String, required: true },
    lastName: { type: String },
    countryCode: { type: String, default: '+91' },
    phone: { type: String, required: true },
    email: { type: String, required: true, unique: true },
    billingAddress: [addressSchema],
    shippingAddress: [addressSchema],
    profileImg: { type: String },
panImage: { type: String },
panNumber: { type: String },

// International customer driving licence details
dlImage: { type: String },
dlNumber: { type: String },
dlFileName: { type: String },
dlFileType: { type: String },
    status: {
        type: String,
        default: "ACTIVE",
        enum: ['ACTIVE', 'INACTIVE']
    },
    fcmTokens: {
    type: [String],
    default: []
},
    claimedCoupons: [{ type: String }],
    unreadCartCount: { type: Number, default: 0 },
    unreadWishlistCount: { type: Number, default: 0 }

}, { timestamps: true });

const User = mongoose.model('User', userSchema);

export default User;
