// Fixed vocabularies used by the new modules (served to the frontend by GET /api/catalog).
// Villages, services and users come from the database; only category lists and unit names live here.
const c = (en, hi, sub = []) => ({ en, hi, sub });

export const SERVICE_CATEGORIES = {
  labour: c('Labour / Majdoor', 'मजदूर', ['Farm labour', 'Construction labour', 'Loading / unloading', 'Skilled labour']),
  tractor: c('Tractor', 'ट्रैक्टर', ['Ploughing', 'Trolley / transport', 'Rotavator', 'Sowing', 'Tractor on rent']),
  jcb: c('JCB / Earth mover', 'जेसीबी', ['JCB', 'Poclain', 'Tipper']),
  harvester: c('Harvesting machine', 'कटाई मशीन', ['Combine harvester', 'Thresher', 'Sugarcane harvester', 'Paddy transplanter']),
  equipment: c('Agricultural equipment', 'कृषि उपकरण', ['Sprayer', 'Pump set', 'Seed drill', 'Other implements']),
  electrician: c('Electrician', 'इलेक्ट्रीशियन', ['House wiring', 'Motor / pump repair', 'Solar', 'Appliance repair']),
  plumber: c('Plumber', 'प्लंबर', ['Pipe fitting', 'Borewell / handpump', 'Tank cleaning']),
  carpenter: c('Carpenter', 'बढ़ई', ['Furniture', 'Doors & windows', 'Farm tools']),
  mechanic: c('Mechanic', 'मैकेनिक', ['Tractor mechanic', 'Bike mechanic', 'Car mechanic', 'Puncture / tyre']),
  driver: c('Driver', 'ड्राइवर', ['Tractor driver', 'Car / jeep driver', 'Truck driver']),
  transport: c('Transport service', 'ट्रांसपोर्ट', ['Pickup / tempo', 'Truck', 'Passenger vehicle', 'Ambulance']),
  shop: c('Local shop', 'दुकान', ['Grocery', 'Agro inputs', 'Hardware', 'Mobile & electronics', 'Other shop']),
  other: c('Other village service', 'अन्य सेवा', []),
};
export const SELL_CATEGORIES = {
  used_tractor: c('Used tractors', 'पुराने ट्रैक्टर'), vehicle: c('Bikes & vehicles', 'बाइक व वाहन'), farm_tools: c('Agriculture tools', 'कृषि औज़ार'),
  electronics: c('Electronics', 'इलेक्ट्रॉनिक्स'), furniture: c('Furniture', 'फर्नीचर'), livestock: c('Cattle & livestock', 'पशु'),
  household: c('Household products', 'घरेलू सामान'), other: c('Other local products', 'अन्य सामान'),
};
export const DIRECTORY_CATEGORIES = {
  panchayat: c('Panchayat', 'पंचायत'), school: c('School', 'स्कूल'), hospital: c('Hospital', 'अस्पताल'), clinic: c('Clinic', 'क्लिनिक'),
  medical_store: c('Medical store', 'मेडिकल स्टोर'), grocery: c('Grocery shop', 'किराना दुकान'), agri_shop: c('Agriculture shop', 'कृषि दुकान'),
  community_place: c('Community place', 'सामुदायिक स्थान'), transport: c('Transport service', 'परिवहन'), public_facility: c('Public facility', 'सार्वजनिक सुविधा'),
  other: c('Other', 'अन्य'),
};
export const REQUIREMENT_CATEGORIES = { ...SERVICE_CATEGORIES };
export const COMPLAINT_CATEGORIES = {
  road: c('Road problem', 'सड़क की समस्या'), water: c('Water supply', 'पानी की आपूर्ति'), electricity: c('Electricity', 'बिजली'),
  drainage: c('Drainage', 'नाली / जल निकासी'), streetlight: c('Street light', 'स्ट्रीट लाइट'), garbage: c('Garbage', 'कूड़ा'), other: c('Other', 'अन्य'),
};
export const COMPLAINT_STATUSES = ['submitted', 'under_review', 'in_progress', 'resolved', 'rejected'];
export const POST_KINDS = {
  general: c('General', 'सामान्य'), news: c('Village news', 'गाँव की खबर'), announcement: c('Announcement', 'घोषणा'), event: c('Event', 'कार्यक्रम'),
  update: c('Local update', 'स्थानीय अपडेट'), lostfound: c('Lost & Found', 'खोया-पाया'),
};
export const PRICE_UNITS = ['per hour', 'per day', 'per acre', 'per bigha', 'per trip', 'per km', 'per piece', 'fixed', 'negotiable'];
export const AVAILABILITY = ['available', 'busy', 'unavailable'];
export const CONDITIONS = ['new', 'like new', 'good', 'fair', 'for parts'];
export const CONTACT_PREFS = ['call', 'whatsapp', 'in-app'];
export const REPORT_REASONS = ['spam', 'fake', 'abusive', 'inappropriate', 'wrong-info', 'scam', 'other'];
export const STATES = ['Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand',
  'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim',
  'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Andaman and Nicobar Islands', 'Chandigarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry'];
// Listing types that carry service / sale / requirement extras, and which taxonomy applies
export const EXTRA_TYPES = { directory: SERVICE_CATEGORIES, agriculture: SERVICE_CATEGORIES, marketplace: SELL_CATEGORIES, help: REQUIREMENT_CATEGORIES,
  health: DIRECTORY_CATEGORIES, education: DIRECTORY_CATEGORIES };
export const REVIEWABLE_TYPES = ['directory', 'agriculture', 'health', 'education', 'marketplace'];
export const BOOKABLE_TYPES = ['directory', 'agriculture'];
export const SERVICE_TYPES = ['directory', 'agriculture'];
