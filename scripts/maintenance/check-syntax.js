// Quick syntax check
const fs = require('fs');

try {
  const content = fs.readFileSync('renderer/renderer.js', 'utf8');
  const lines = content.split('\\n');
  
  let braceStack = [];
  let parenStack = [];
  
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNum = i + 1;
    
    for (let j = 0; j < line.length; j++) {
      const char = line[j];
      
      if (char === '{') braceStack.push({ line: lineNum, col: j + 1 });
      else if (char === '}') {
        if (braceStack.length === 0) {
          console.log(`ERROR: Unmatched } at line ${lineNum}, col ${j + 1}`);
        } else {
          braceStack.pop();
        }
      }
      else if (char === '(') parenStack.push({ line: lineNum, col: j + 1 });
      else if (char === ')') {
        if (parenStack.length === 0) {
          console.log(`ERROR: Unmatched ) at line ${lineNum}, col ${j + 1}`);
        } else {
          parenStack.pop();
        }
      }
    }
  }
  
  console.log(`Remaining unmatched braces: ${braceStack.length}`);
  console.log(`Remaining unmatched parens: ${parenStack.length}`);
  
  if (braceStack.length > 0) {
    console.log('Unmatched opening braces:');
    braceStack.forEach(b => console.log(`  Line ${b.line}, col ${b.col}`));
  }
  
  if (parenStack.length > 0) {
    console.log('Unmatched opening parens:');
    parenStack.forEach(p => console.log(`  Line ${p.line}, col ${p.col}`));
  }
  
} catch (error) {
  console.error('Error:', error.message);
}
