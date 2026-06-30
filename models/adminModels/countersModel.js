import mongoose from "mongoose";

const counter = new mongoose.Schema({
    name:{
        type:String,
    },
    counts:{
        type:String
    }
})

const counterSchema = new mongoose.Schema({
    counters:[counter]
})

const Counters = mongoose.model('Counters',counterSchema)
export default Counters