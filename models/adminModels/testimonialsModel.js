import mongoose from 'mongoose';

const testimonialSchema = new mongoose.Schema({
  customerName: { type: String, required: true },
  image: {
    type: [String],
    required: true,
    validate: [arrayLimit, 'At least one image is required.']
  }
});

function arrayLimit(val) {
  return val.length > 0;
}

const Testimonials = mongoose.model('Testimonials', testimonialSchema);
export default Testimonials;
