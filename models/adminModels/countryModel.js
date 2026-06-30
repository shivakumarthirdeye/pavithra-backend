import mongoose from "mongoose";

const countrySchema = new mongoose.Schema({
    name:{
        type:String,
        required:true
    },
    status:{
        type:String,
        enum:['ACTIVE','INACTIVE'],
        default:'ACTIVE'
    }
},{timestamps:true});

const Countries = mongoose.model('Countries',countrySchema)
export default Countries