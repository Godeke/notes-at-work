// Test CSP and image path resolution
console.log('=== Debugging Image Rendering Issues ===');

// Wait for DOM to be ready
document.addEventListener('DOMContentLoaded', function() {
  console.log('DOM loaded');
  
  // Check current page location
  console.log('Current location:', window.location.href);
  console.log('Current pathname:', window.location.pathname);
  console.log('Base URL:', document.baseURI);
  
  // Monitor for CSP violations
  document.addEventListener('securitypolicyviolation', function(e) {
    console.error('CSP Violation:', {
      violatedDirective: e.violatedDirective,
      blockedURI: e.blockedURI,
      documentURI: e.documentURI,
      effectiveDirective: e.effectiveDirective
    });
  });
  
  // Check preview images
  function checkImages() {
    const preview = document.getElementById('preview');
    if (preview) {
      const images = preview.querySelectorAll('img');
      console.log('Images found in preview:', images.length);
      
      images.forEach((img, index) => {
        console.log(`Image ${index + 1}:`, {
          src: img.src,
          originalSrc: img.getAttribute('src'),
          complete: img.complete,
          naturalWidth: img.naturalWidth,
          naturalHeight: img.naturalHeight
        });
        
        // Test if image loads
        img.onload = function() {
          console.log(`Image ${index + 1} loaded successfully`);
        };
        
        img.onerror = function() {
          console.error(`Image ${index + 1} failed to load:`, img.src);
        };
      });
    }
  }
  
  // Check images periodically
  setInterval(checkImages, 2000);
  
  // Initial check
  setTimeout(checkImages, 1000);
});

// Global debug functions
window.debugImages = function() {
  const preview = document.getElementById('preview');
  if (preview) {
    const images = preview.querySelectorAll('img');
    images.forEach((img, index) => {
      console.log(`Image ${index + 1}:`, {
        src: img.src,
        originalSrc: img.getAttribute('src'),
        resolved: new URL(img.src, document.baseURI).href
      });
    });
  }
};

window.testImagePath = function(path) {
  const img = new Image();
  img.onload = () => console.log('✓ Image loads:', path);
  img.onerror = () => console.error('✗ Image fails:', path);
  img.src = path;
};

console.log('Debug script loaded. Use debugImages() and testImagePath() in console.');
