import mongoose from "mongoose";

const goldrateSchema = new mongoose.Schema({
   k22:{
       type:Number,
    },
    k18:{
        type:Number
    },
    gst:{
        type:Number
    }
})

const GoldRate = mongoose.model('GoldRate',goldrateSchema);
export default GoldRate