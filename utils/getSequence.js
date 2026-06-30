import Increment from "../models/commonModel/counter.js";

const getNextSequenceValue = async (sequenceName) => {

    // change to uppercase
    let sequenceNameCase = sequenceName.toUpperCase();

    try {
        const data = await Increment.findById({
            _id: sequenceNameCase
        })

        if (data) {
            var sequenceDocument = await Increment.findByIdAndUpdate({
                _id: sequenceNameCase,
            }, {
                $inc: {
                    sequence: 1
                }
            }, {
                new: true
            });

            return sequenceDocument.sequence;
        } else {
            const startValue = sequenceNameCase === "ORDER" ? 1 : 1000;
            var sequenceDocument = await Increment.create({
                _id: sequenceNameCase,
                sequence: startValue
            })

            return sequenceDocument.sequence
        }
    }
    catch (err) {
        console.log(err)
    }
}

export default getNextSequenceValue;