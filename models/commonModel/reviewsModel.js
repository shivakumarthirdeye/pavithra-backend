import mongoose from "mongoose";
import { Schema } from "mongoose";

const reviewSchema = new mongoose.Schema({
    userId: {
        type: Schema.Types.ObjectId,
        ref: 'User'
    },
    productId: {
        type: Number,
        ref: "Product"
    },
    orderId: {
        type: Number,
        ref: 'Order'
    },
    ratings: {
        type: Number
    },
    review: {
        type: String
    },
    images: {
        type: [String]
    },
    status: {
        type: String,
        enum: ['PENDING', 'APPROVED', 'REJECTED'],
        default: 'PENDING'
    }
}, { timestamps: true })

const Review = mongoose.model('Review', reviewSchema);
export default Review