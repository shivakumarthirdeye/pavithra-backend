import mongoose from "mongoose";

const instaSchema = new mongoose.Schema({
    image1:{
        type:String
    },
    image2:{
        type:String
    },
    buttonLink:{
        type:String
    }
},{timestamps:true})

const instagramSchema = new mongoose.Schema({
    instagram:[instaSchema]
})

const Instagram = mongoose.model('Instagram',instagramSchema)
export default Instagram