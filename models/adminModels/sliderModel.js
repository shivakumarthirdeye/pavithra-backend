import mongoose from 'mongoose';

const sliderSchema = new mongoose.Schema({
  title: { type: String, required: true },
  description: { type: String },
  image: { type: String, required: true },
  buttonText: { type: String },
  buttonLink: { type: String },
});

const slidersSchema = new mongoose.Schema({
  sliders: [sliderSchema],
});

const Sliders = mongoose.model('Sliders', slidersSchema)
export default Sliders