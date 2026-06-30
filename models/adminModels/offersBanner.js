import mongoose from 'mongoose';

const offersBannerSchema = new mongoose.Schema({
  title: { type: String, required: true },
  subtitle: { type: String },
  image: { type: String, required: true },
  buttonText: { type: String }, 
  buttonLink: { type: String },
});


const OfferBanner = mongoose.model('OfferBanner', offersBannerSchema)
export default OfferBanner