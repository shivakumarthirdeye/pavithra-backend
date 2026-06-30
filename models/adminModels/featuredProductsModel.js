import mongoose, { Schema } from 'mongoose';

const featurerProSchema = new mongoose.Schema({
  products: [{
    type: Number,
    ref: 'Product'
  }]
});


const FeaturedProduct = mongoose.model('FeaturedProduct',featurerProSchema)

export default FeaturedProduct;