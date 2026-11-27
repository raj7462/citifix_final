import mongoose from 'mongoose';

const portalIssueSchema = new mongoose.Schema(
  {
    issueType: {
      type: String,
      enum: [
        'A bug or error',
        'Something is not loading or working',
        'A suggestion for the portal',
      ],
      required: true,
    },
    where: {
      type: String,
      trim: true,
      default: '',
    },
    description: {
      type: String,
      required: [true, 'Issue description is required'],
      trim: true,
      minlength: [10, 'Describe the issue in at least 10 characters'],
      maxlength: 3000,
    },
    device: {
      type: String,
      trim: true,
      default: '',
    },
    contact: {
      type: String,
      required: [true, 'Contact email or phone is required'],
      trim: true,
    },
    screenshotUrl: {
      type: String,
      default: '',
    },
    status: {
      type: String,
      enum: ['open', 'triaged', 'resolved'],
      default: 'open',
    },
  },
  { timestamps: true }
);

export default mongoose.model('PortalIssue', portalIssueSchema);
