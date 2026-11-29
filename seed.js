// Master data seeds + demo accounts. Row shape: {id,name,nameHi,village,detail,tag,img,status,createdBy}
const row = (id, name, nameHi, village, detail, tag, img, status = 'approved') =>
  ({ id, name, nameHi, village, detail, tag, img, status, createdBy: 'seed' });

export const IMAGES = ['village', 'shop', 'clinic', 'tractor', 'field', 'school', 'market', 'community', 'road'];

export const ENTITIES = {
  villages: { icon: '🏘️', en: 'Explore Villages', hi: 'गाँव खोजें', tags: ['Verified'], userCanAdd: false, rows: [
    row('tabar', 'Tabar', 'टबर', 'Tabar', 'Nakur, Saharanpur UP · 2.4K people', 'Verified', 'village'),
    row('nakur', 'Nakur', 'नकुड़', 'Nakur', 'Saharanpur UP · 8K people', 'Verified', 'road'),
    row('gangoh', 'Gangoh', 'गंगोह', 'Gangoh', 'Saharanpur UP · 12K people', 'Verified', 'market'),
    row('rampur', 'Rampur', 'रामपुर', 'Rampur', 'Saharanpur UP · 3K people', '', 'field') ] },
  directory: { icon: '🏪', en: 'Business Directory', hi: 'व्यापार निर्देशिका', tags: ['Verified', 'Shop', 'Service'], userCanAdd: false, rows: [
    row('b1', 'Sharma Agro Store', 'शर्मा एग्रो स्टोर', 'Tabar', '★ 4.8 (124) · Seeds, fertiliser', 'Verified', 'shop'),
    row('b2', 'Singh Clinic', 'सिंह क्लिनिक', 'Nakur', '★ 4.7 (96) · General physician', 'Verified', 'clinic'),
    row('b3', 'Raju Tractor Service', 'राजू ट्रैक्टर सर्विस', 'Tabar', '★ 4.9 (76) · Rent & repair', 'Verified', 'tractor'),
    row('b4', 'Verma Hardware', 'वर्मा हार्डवेयर', 'Gangoh', '★ 4.5 (40) · Tools, pipes', 'Shop', 'shop') ] },
  jobs: { icon: '💼', en: 'Latest Jobs', hi: 'ताजा नौकरी', tags: ['Full Time', 'Part Time'], userCanAdd: true, rows: [
    row('j1', 'Supply Chain Staff', 'सप्लाई चैन स्टाफ', 'Saharanpur', '₹15k-25k per month', 'Full Time', 'market'),
    row('j2', 'Driver', 'ड्राइवर की नौकरी', 'Nakur', '₹12k-18k per month', 'Part Time', 'road'),
    row('j3', 'Computer Operator', 'कंप्यूटर ऑपरेटर', 'Tabar', '₹10k-15k per month', 'Full Time', 'school'),
    row('j4', 'Farm Supervisor', 'खेत सुपरवाइज़र', 'Gangoh', '₹9k-14k per month', 'Full Time', 'field') ] },
  help: { icon: '🙋', en: 'Help Requests', hi: 'सहायता अनुरोध', tags: ['Open', 'In Progress', 'Urgent'], userCanAdd: true, rows: [
    row('h1', 'Tractor needed on rent', 'ट्रैक्टर किराये पर चाहिए', 'Tabar', 'Posted 2h ago', 'Open', 'tractor'),
    row('h2', 'Water logging in lane', 'गली में पानी भर रहा है', 'Nakur', 'Posted 3h ago', 'In Progress', 'road'),
    row('h3', 'Blood donor needed (B+)', 'खून की जरूरत है', 'Saharanpur', 'Posted 4h ago', 'Urgent', 'clinic'),
    row('h4', 'Need a tutor for class 10', 'कक्षा 10 के लिए ट्यूटर चाहिए', 'Rampur', 'Awaiting approval', 'Open', 'school', 'pending') ] },
  marketplace: { icon: '🛒', en: 'Marketplace', hi: 'खरीद-बिक्री', tags: ['Sell', 'Rent'], userCanAdd: true, rows: [
    row('m1', 'Sahiwal cow', 'साहीवाल गाय', 'Tabar', '₹55,000', 'Sell', 'field'),
    row('m2', 'Wheat seed 40kg', 'गेहूँ बीज 40 किग्रा', 'Nakur', '₹1,800', 'Sell', 'market'),
    row('m3', 'Tractor on rent', 'ट्रैक्टर किराये पर', 'Tabar', '₹600 / hour', 'Rent', 'tractor'),
    row('m4', 'Used cycle', 'पुरानी साइकिल', 'Gangoh', '₹2,500', 'Sell', 'road', 'pending') ] },
  agriculture: { icon: '🚜', en: 'Farming & Machines', hi: 'खेती / मशीन', tags: ['Rent', 'Service'], userCanAdd: false, rows: [
    row('a1', 'Tractor rental', 'ट्रैक्टर किराया', 'Tabar', '₹600 per hour', 'Rent', 'tractor'),
    row('a2', 'Mandi price: Wheat', 'मंडी भाव: गेहूँ', 'Saharanpur', '₹2,275 / quintal', 'Service', 'field'),
    row('a3', 'Soil testing camp', 'मिट्टी जाँच शिविर', 'Nakur', 'Free · every Sunday', 'Service', 'field') ] },
  health: { icon: '🏥', en: 'Health', hi: 'स्वास्थ्य', tags: ['Verified', 'Camp'], userCanAdd: false, rows: [
    row('hl1', 'Primary Health Centre', 'प्राथमिक स्वास्थ्य केंद्र', 'Nakur', '8am - 4pm', 'Verified', 'clinic'),
    row('hl2', 'Vaccination camp', 'टीकाकरण शिविर', 'Tabar', 'Saturday 10am', 'Camp', 'community'),
    row('hl3', 'Jan Aushadhi store', 'जन औषधि केंद्र', 'Nakur', 'Low cost medicines', 'Verified', 'shop') ] },
  education: { icon: '🎓', en: 'Education', hi: 'शिक्षा', tags: ['School', 'Course'], userCanAdd: false, rows: [
    row('e1', 'Govt. Primary School', 'सरकारी प्राथमिक विद्यालय', 'Tabar', 'Class 1-5', 'School', 'school'),
    row('e2', 'Computer course', 'कंप्यूटर कोर्स', 'Nakur', '3 months · ₹1,500', 'Course', 'school'),
    row('e3', 'Village library', 'गाँव पुस्तकालय', 'Tabar', 'Open 9am - 6pm', 'School', 'community') ] },
  community: { icon: '🎉', en: 'Community', hi: 'समुदाय', tags: ['Event', 'Group'], userCanAdd: false, rows: [
    row('c1', 'Cricket tournament', 'क्रिकेट प्रतियोगिता', 'Nakur', '12 Dec', 'Event', 'community'),
    row('c2', 'Tree plantation drive', 'वृक्षारोपण', 'Gangoh', '20 Dec', 'Event', 'field'),
    row('c3', 'Women self-help group', 'महिला स्वयं सहायता समूह', 'Tabar', 'Every Friday', 'Group', 'community') ] },
  problems: { icon: '🚧', en: 'Village Problems', hi: 'गाँव की समस्याएँ', tags: ['Reported', 'In Progress', 'Urgent'], userCanAdd: true, rows: [
    row('p1', 'Broken streetlight', 'खराब स्ट्रीट लाइट', 'Tabar', 'Near school', 'Reported', 'road'),
    row('p2', 'Road potholes', 'सड़क में गड्ढे', 'Nakur', 'Main market road', 'In Progress', 'road'),
    row('p3', 'Handpump repair', 'हैंडपंप मरम्मत', 'Gangoh', 'Ward 4', 'Urgent', 'village') ] },
};

// Demo accounts (frontend only; passwords live in localStorage, never reuse real ones)
export const ACCOUNTS = [
  { id: 'u1', name: 'Admin', email: 'admin@gaonloop.in', password: 'admin123', role: 'admin', village: 'Tabar' },
  { id: 'u2', name: 'Moderator', email: 'mod@gaonloop.in', password: 'mod123', role: 'moderator', village: 'Nakur' },
  { id: 'u3', name: 'Ramesh Kumar', email: 'villager@gaonloop.in', password: 'user123', role: 'villager', village: 'Tabar' },
  { id: 'u4', name: 'Sharma Agro', email: 'business@gaonloop.in', password: 'biz123', role: 'business', village: 'Tabar' },
];
export const ROLES = ['admin', 'moderator', 'business', 'villager'];

// Demo contact numbers (fake) so the privacy / contact flow can be tried
ENTITIES.directory.rows.forEach((r, i) => { r.phone = `98765000${10 + i}`; });
ENTITIES.health.rows.forEach((r, i) => { r.phone = `98765000${20 + i}`; });
ACCOUNTS.forEach((a, i) => { a.phone = `98765001${10 + i}`; });
