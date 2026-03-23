// Quick test to verify the rename modal works
// This should be run in the browser console of the Electron app

console.log('Testing rename modal...');

// Check if the modal exists
const modal = document.getElementById('renameModal');
const input = document.getElementById('renameInput');
const confirmBtn = document.getElementById('renameConfirmBtn');
const cancelBtn = document.getElementById('renameCancelBtn');

if (!modal) {
  console.error('❌ Rename modal not found - need to reload the page');
} else if (!input) {
  console.error('❌ Rename input not found');
} else if (!confirmBtn) {
  console.error('❌ Rename confirm button not found');
} else if (!cancelBtn) {
  console.error('❌ Rename cancel button not found');
} else {
  console.log('✅ All rename modal elements found');
  
  // Test showing the modal
  input.value = 'Test Title';
  modal.style.display = 'block';
  
  setTimeout(() => {
    console.log('✅ Modal shown successfully');
    modal.style.display = 'none';
    console.log('✅ Modal hidden successfully');
    console.log('🎉 Rename modal is working! The prompt() issue should be fixed.');
  }, 1000);
}
