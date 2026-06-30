import mongoose, { model, Schema, ObjectId, mongo } from "mongoose";

const counter = new Schema({
    _id: {
        type: String,
        required: true
    },
    sequence: {
        type: Number,
        default: 1000
    }
})

const Increment  = mongoose.model("Increment",counter)
export default Increment