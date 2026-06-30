import mongoose, { Schema } from "mongoose";

const wishlistSchema = new mongoose.Schema({
    userId:{
        type:Schema.Types.ObjectId,
        refer:'User'
    },
    productId:{
        type:Number,
        refer:'Product'
    },
    quantity:{
        type:Number,
        default:1
    }
},{timestamps:true})


const Wishlist = mongoose.model('Wishlist',wishlistSchema)

export default Wishlist