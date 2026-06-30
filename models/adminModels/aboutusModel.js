
import mongoose from 'mongoose';

const aboutusSchema = new mongoose.Schema({
    title: {
        type: String,
        required: true
    },  
    description: {
        type: String
    },
    image1: {
        type: String,
        required: true
    },
    image2: {
        type: String,
        required: true
    },
});

const Aboutus = mongoose.model('Aboutus', aboutusSchema)
export default Aboutus