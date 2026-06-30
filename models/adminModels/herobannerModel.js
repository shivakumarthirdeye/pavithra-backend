import mongoose from 'mongoose';

const bannerSchema = new mongoose.Schema({
  title: { type: String, required: true },
  description: { type: String },
  image: { type: String, required: true },
  buttonText: { type: String },
  buttonLink: { type: String },
});

const heroBannerSchema = new mongoose.Schema({
  banner: [bannerSchema],
});

const HeroBanner = mongoose.model('HeroBanner', heroBannerSchema)
export default HeroBanner