const { encodeImagePath } = require('../renderer/renderSecurity');
const path = require('path');

class ImageHandler {
  constructor(fileManager) {
    this.fileManager = fileManager;
  }

  insertLinkedImage(noteContent, imageUrl, alt='image') {
    return `${noteContent}\n\n![${alt}](${imageUrl})\n`;
  }

  async insertAttachmentImage(noteContent, noteSlug, buffer, filename, alt='image') {
    const storedPath = await this.fileManager.saveAttachment(noteSlug, buffer, filename);
    const rel = path.relative(process.cwd(), storedPath).replace(/\\/g, '/');
    return this.insertLinkedImage(noteContent, encodeImagePath(rel), alt);
  }
}

module.exports = ImageHandler;
