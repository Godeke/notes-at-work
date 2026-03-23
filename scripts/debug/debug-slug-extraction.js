// Debug the slug extraction issue
const path1 = "data/notes/example-with-space.md";
const path2 = "/data/notes/example-with-space.md";

console.log('Testing slug extraction:');
console.log(`Path: ${path1}`);
console.log(`split('/'): ${JSON.stringify(path1.split('/'))}`);
console.log(`pop(): ${path1.split('/').pop()}`);
console.log(`replace(/\\.md$/,''): ${path1.split('/').pop().replace(/\\.md$/,'')}`);

console.log('\\nPath 2:');
console.log(`Path: ${path2}`);
console.log(`split('/'): ${JSON.stringify(path2.split('/'))}`);
console.log(`pop(): ${path2.split('/').pop()}`);
console.log(`replace(/\\.md$/,''): ${path2.split('/').pop().replace(/\\.md$/,'')}`);

// Test the exact problem case
const problemPath = "data/notes/example-with-space.md";
const slug = problemPath.split('/').pop().replace(/\\.md$/,'');
console.log(`\\nProblem case: "${problemPath}" -> "${slug}"`);

// Test with wrong regex like in my simulation
const wrongSlug = problemPath.split('/').pop().replace(/\.md$/,'');
console.log(`Wrong regex: "${problemPath}" -> "${wrongSlug}"`);

// The issue in my test was using \\. instead of \\\\. in the replacement!
