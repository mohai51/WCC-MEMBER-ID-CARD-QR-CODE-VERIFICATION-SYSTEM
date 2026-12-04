const mongoose = require('mongoose');

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

const memberSchema = new mongoose.Schema(
  {
    fullName: {
      type: String,
      required: [true, 'Full name is required'],
      trim: true,
      maxlength: 120,
    },
    mobileNumber: {
      type: String,
      required: [true, 'Mobile number is required'],
      trim: true,
      maxlength: 25,
    },
    bloodGroup: {
      type: String,
      required: [true, 'Blood group is required'],
      enum: {
        values: BLOOD_GROUPS,
        message: 'Invalid blood group',
      },
    },
    email: {
      type: String,
      required: [true, 'Email address is required'],
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 160,
    },
    memberId: {
      type: String,
      required: [true, 'Member ID is required'],
      unique: true,
      uppercase: true,
      trim: true,
      maxlength: 50,
    },
    designation: {
      type: String,
      required: [true, 'Designation is required'],
      trim: true,
      maxlength: 100,
    },
    profilePhoto: {
      type: String,
      default: null,
    },
    hasPhoto: {
      type: Boolean,
      default: false,
    },
    verificationToken: {
      type: String,
      required: true,
      unique: true,
    },
    issueDate: {
      type: Date,
      required: [true, 'Issue date is required'],
    },
    expiryDate: {
      type: Date,
      default: null,
    },
    status: {
      type: String,
      enum: ['active', 'inactive'],
      default: 'active',
    },
  },
  {
    timestamps: true,
  }
);

memberSchema.index({ createdAt: -1 });
memberSchema.index({ status: 1, expiryDate: 1, createdAt: -1 });
memberSchema.index({ designation: 1, createdAt: -1 });

memberSchema.pre('save', function syncHasPhoto() {
  this.hasPhoto = Boolean(this.profilePhoto);
});

module.exports = mongoose.model('Member', memberSchema);
module.exports.BLOOD_GROUPS = BLOOD_GROUPS;
