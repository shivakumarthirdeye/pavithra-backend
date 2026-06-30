
import mongoose from 'mongoose';

const termsAndConditionSchema = new mongoose.Schema({ 
    termsAndCondition: {
        type: String
    },
    
});

const termsAndCondition = mongoose.model('termsAndCondition', termsAndConditionSchema)
export default termsAndCondition