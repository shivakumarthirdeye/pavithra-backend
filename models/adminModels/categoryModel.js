import mongoose, { Schema } from "mongoose";

const categorySchema = new Schema({
        name: {
            type: String,
            required: true,
        },
        description: {
            type: String,
        },
       
        thumbnailPhoto:{ type: String },
        isCategory: {
            type: Boolean,
        },
        status:{
            type:String,
            enum:['ACTIVE','INACTIVE'],
            default:'ACTIVE'
        },
        parentId: {
            type: Schema.Types.ObjectId
        }
   
},{timestamps:true})

const Category = mongoose.model('Category',categorySchema)
export default Category;
