import mongoose, { Schema } from 'mongoose';

const categoriesSchema = new mongoose.Schema({
  categories: {
    type: [Schema.Types.ObjectId],
    ref:'Category',
  },
});


const TopCategory = mongoose.model('TopCategory',categoriesSchema)

export default TopCategory;