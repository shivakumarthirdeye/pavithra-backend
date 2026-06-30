import mongoose, { Schema } from 'mongoose';

const brandsliderSchema = new mongoose.Schema({
  brandSliders: {
    type: [String],
  },
});

const Brandslider = mongoose.model('Brandslider',brandsliderSchema)

export default Brandslider;