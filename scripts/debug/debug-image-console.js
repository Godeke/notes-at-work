// Add this to the browser console to debug what's happening

console.log('=== Debugging Image Rendering ===');

// 1. Check if markdown-it is loaded
console.log('1. markdown-it available:', !!window.markdownit);

// 2. Check the current editor content
console.log('2. Editor content:');
console.log(document.getElementById('editor').value);

// 3. Test markdown-it directly
if (window.markdownit) {
  const md = window.markdownit({ html:true, linkify:true, typographer:true });
  const testMarkdown = '![Test Image](data/attachments/salesforce/test.jpg)';
  const rendered = md.render(testMarkdown);
  console.log('3. Direct markdown-it test:');
  console.log('Input:', testMarkdown);
  console.log('Output:', rendered);
}

// 4. Check what's actually in the preview
const preview = document.getElementById('preview');
console.log('4. Preview HTML:');
console.log(preview.innerHTML);

// 5. Check for img tags
const images = preview.querySelectorAll('img');
console.log('5. Found img tags:', images.length);
images.forEach((img, i) => {
  console.log(`Image ${i}:`, img.outerHTML);
  console.log(`Src:`, img.getAttribute('src'));
});

// 6. Check for any raw markdown that wasn't converted
const textContent = preview.textContent;
if (textContent.includes('![') && textContent.includes('](')) {
  console.log('6. ⚠️ Found unconverted markdown in preview text:', textContent.match(/!\[[^\]]*\]\([^)]*\)/g));
}

console.log('=== Debug Complete ===');
