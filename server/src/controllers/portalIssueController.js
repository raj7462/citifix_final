import PortalIssue from '../models/PortalIssue.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { saveFile, removeFile } from '../services/storage.js';
import { ApiError, str, isEmail } from '../utils/validate.js';

// POST /api/portal-issues
export const createPortalIssue = asyncHandler(async (req, res) => {
  const data = {
    issueType: str(req.body.issueType, { name: 'Issue type', required: true }),
    where: str(req.body.where, { max: 200 }),
    description: str(req.body.description, { name: 'Description', required: true, min: 10, max: 3000 }),
    device: str(req.body.device, { max: 200 }),
    contact: str(req.body.contact, { name: 'Contact email or phone', required: true, max: 120 }),
  };
  const phone = data.contact.replace(/[\s-]/g, '').replace(/^(\+91|91(?=\d{10}$))/, '');
  if (!isEmail(data.contact) && !/^[6-9]\d{9}$/.test(phone)) {
    throw new ApiError(400, 'Enter a valid email address or 10-digit mobile number.');
  }
  await new PortalIssue(data).validate();
  // Screenshots may contain personal data, so they are stored privately.
  const saved = req.file ? await saveFile(req.file, { folder: 'portal-issues', isPrivate: true }) : null;
  try {
    const issue = await PortalIssue.create({ ...data, screenshotUrl: saved?.ref || '' });
    res.status(201).json({ success: true, id: issue._id, message: 'Portal issue logged for team localhost:005.' });
  } catch (err) {
    if (saved) await removeFile(saved.ref);
    throw err;
  }
});
