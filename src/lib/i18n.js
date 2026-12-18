// ─────────────────────────────────────────────────────────────────────────────
//  Borwell i18n Translation Engine
//  Languages: en (English), hi (Hindi/Devanagari), hl (Hinglish/Roman)
//  Usage: import { t } from '@/lib/i18n'  → t('dashboard')
//  Keys never bleed into data values. Fallback = English.
// ─────────────────────────────────────────────────────────────────────────────

// ── Translation Dictionaries ─────────────────────────────────────────────────
export const translations = {

  // ── Navigation ────────────────────────────────────────────────────────────
  nav_dashboard: { en: 'Dashboard', hi: 'डैशबोर्ड', hl: 'Dashboard' },
  nav_customers: { en: 'Customers', hi: 'ग्राहक', hl: 'Grahak' },
  nav_vehicles: { en: 'Vehicles', hi: 'वाहन', hl: 'Gaadiyan' },
  nav_jobs: { en: 'Borewell Jobs', hi: 'बोरवेल कार्य', hl: 'Borewell Kaam' },
  nav_fuel: { en: 'Fuel', hi: 'ईंधन', hl: 'Diesel' },
  nav_inventory: { en: 'Pipe Inventory', hi: 'पाइप स्टॉक', hl: 'Pipe Stock' },
  nav_billing: { en: 'Billing', hi: 'बिलिंग', hl: 'Billing' },
  nav_payments: { en: 'Payments', hi: 'भुगतान', hl: 'Bhugtan' },
  nav_expenses: { en: 'Expenses', hi: 'खर्च', hl: 'Kharch' },
  nav_reports: { en: 'Reports', hi: 'रिपोर्ट', hl: 'Reports' },
  nav_settings: { en: 'Settings', hi: 'सेटिंग्स', hl: 'Settings' },
  nav_sign_out: { en: 'Sign Out', hi: 'साइन आउट', hl: 'Sign Out Karein' },

  // ── Dashboard ────────────────────────────────────────────────────────────
  dashboard: { en: 'Dashboard', hi: 'डैशबोर्ड', hl: 'Dashboard' },
  dashboard_subtitle: { en: 'Business overview and quick summary', hi: 'व्यवसाय की संक्षिप्त जानकारी', hl: 'Business ka Quick Summary' },
  total_customers: { en: 'Total Customers', hi: 'कुल ग्राहक', hl: 'Total Grahak' },
  total_vehicles: { en: 'Vehicles', hi: 'वाहन', hl: 'Gaadiyan' },
  total_jobs: { en: 'Total Jobs', hi: 'कुल कार्य', hl: 'Total Kaam' },
  completed_jobs: { en: 'Completed Jobs', hi: 'पूर्ण कार्य', hl: 'Poore Kaam' },
  total_billing: { en: 'Total Billing', hi: 'कुल बिलिंग', hl: 'Total Billing' },
  payments_received: { en: 'Payments Received', hi: 'प्राप्त भुगतान', hl: 'Mila Bhugtan' },
  outstanding: { en: 'Outstanding', hi: 'बकाया', hl: 'Baaki Rakam' },
  fuel_expenses: { en: 'Fuel Expenses', hi: 'ईंधन खर्च', hl: 'Diesel Kharch' },
  recent_jobs: { en: 'Recent Jobs', hi: 'हाल के कार्य', hl: 'Naaye Kaam' },
  pending_payments: { en: 'Pending Payments', hi: 'लंबित भुगतान', hl: 'Baaki Bhugtan' },
  view_all: { en: 'View all', hi: 'सभी देखें', hl: 'Sab Dekho' },
  active: { en: 'active', hi: 'सक्रिय', hl: 'active' },

  // ── Common Actions ────────────────────────────────────────────────────────
  save: { en: 'Save', hi: 'सेव करें', hl: 'Save Karein' },
  cancel: { en: 'Cancel', hi: 'रद्द करें', hl: 'Cancel Karein' },
  edit: { en: 'Edit', hi: 'संपादित करें', hl: 'Edit Karein' },
  delete: { en: 'Delete', hi: 'हटाएँ', hl: 'Delete Karein' },
  add: { en: 'Add', hi: 'जोड़ें', hl: 'Add Karein' },
  search: { en: 'Search', hi: 'खोजें', hl: 'Search Karein' },
  filter: { en: 'Filter', hi: 'फ़िल्टर', hl: 'Filter' },
  back: { en: 'Back', hi: 'वापस', hl: 'Wapas' },
  close: { en: 'Close', hi: 'बंद करें', hl: 'Band Karein' },
  submit: { en: 'Submit', hi: 'जमा करें', hl: 'Submit Karein' },
  update: { en: 'Update', hi: 'अपडेट करें', hl: 'Update Karein' },
  create: { en: 'Create', hi: 'बनाएँ', hl: 'Banao' },
  download: { en: 'Download', hi: 'डाउनलोड करें', hl: 'Download Karein' },
  upload: { en: 'Upload', hi: 'अपलोड करें', hl: 'Upload Karein' },
  print: { en: 'Print', hi: 'प्रिंट करें', hl: 'Print Karein' },
  loading: { en: 'Loading...', hi: 'लोड हो रहा है...', hl: 'Loading...' },
  confirm: { en: 'Confirm', hi: 'पुष्टि करें', hl: 'Confirm Karein' },
  yes: { en: 'Yes', hi: 'हाँ', hl: 'Haan' },
  no: { en: 'No', hi: 'नहीं', hl: 'Nahi' },
  optional: { en: 'Optional', hi: 'वैकल्पिक', hl: 'Optional' },
  required: { en: 'Required', hi: 'आवश्यक', hl: 'Zaroori' },
  all: { en: 'All', hi: 'सभी', hl: 'Sab' },
  none: { en: 'None', hi: 'कोई नहीं', hl: 'Koi Nahi' },
  select: { en: 'Select', hi: 'चुनें', hl: 'Chuno' },
  export: { en: 'Export', hi: 'निर्यात करें', hl: 'Export Karein' },
  refresh: { en: 'Refresh', hi: 'रीफ्रेश करें', hl: 'Refresh Karein' },

  // ── Status Labels ─────────────────────────────────────────────────────────
  status: { en: 'Status', hi: 'स्थिति', hl: 'Status' },
  pending: { en: 'Pending', hi: 'लंबित', hl: 'Baaki Hai' },
  vehicle_assigned: { en: 'Vehicle Assigned', hi: 'वाहन सौंपा गया', hl: 'Gaadi Assign Hui' },
  dispatched: { en: 'Dispatched', hi: 'भेज दिया गया', hl: 'Bhej Diya' },
  in_progress: { en: 'In Progress', hi: 'जारी है', hl: 'Chal Raha Hai' },
  completed: { en: 'Completed', hi: 'पूर्ण', hl: 'Poora Ho Gaya' },
  invoice_generated: { en: 'Invoice Generated', hi: 'बिल बनाया गया', hl: 'Bill Ban Gaya' },
  partially_paid: { en: 'Partially Paid', hi: 'आंशिक भुगतान', hl: 'Thoda Bhar Mila' },
  fully_paid: { en: 'Fully Paid', hi: 'पूरा भुगतान', hl: 'Pura Bhugtan Mila' },
  cancelled: { en: 'Cancelled', hi: 'रद्द किया गया', hl: 'Cancel Ho Gaya' },
  paid: { en: 'Paid', hi: 'भुगतान हो गया', hl: 'Bhugtan Ho Gaya' },
  unpaid: { en: 'Unpaid', hi: 'बकाया', hl: 'Nahi Mila' },
  not_billed: { en: 'Not Billed', hi: 'बिल नहीं बना', hl: 'Bill Nahi Bana' },
  all_status: { en: 'All Status', hi: 'सभी स्थिति', hl: 'Sab Status' },

  // ── Customers ─────────────────────────────────────────────────────────────
  customers: { en: 'Customers', hi: 'ग्राहक', hl: 'Grahak' },
  customer: { en: 'Customer', hi: 'ग्राहक', hl: 'Grahak' },
  add_customer: { en: 'Add Customer', hi: 'ग्राहक जोड़ें', hl: 'Grahak Jodo' },
  edit_customer: { en: 'Edit Customer', hi: 'ग्राहक संपादित करें', hl: 'Grahak Edit Karein' },
  customer_name: { en: 'Customer Name', hi: 'ग्राहक का नाम', hl: 'Grahak ka Naam' },
  mobile_number: { en: 'Mobile Number', hi: 'मोबाइल नंबर', hl: 'Mobile Number' },
  alt_mobile: { en: 'Alternative Mobile', hi: 'वैकल्पिक मोबाइल', hl: 'Doosra Mobile' },
  village_area: { en: 'Village / Area', hi: 'गाँव / क्षेत्र', hl: 'Gaon / Area' },
  notes: { en: 'Notes', hi: 'नोट्स', hl: 'Notes' },
  search_customers: { en: 'Search customers...', hi: 'ग्राहक खोजें...', hl: 'Grahak dhundho...' },
  no_customers: { en: 'No customers found', hi: 'कोई ग्राहक नहीं मिला', hl: 'Koi Grahak Nahi Mila' },
  total_billed: { en: 'Total Billed', hi: 'कुल बिल', hl: 'Total Bill' },
  total_paid: { en: 'Total Paid', hi: 'कुल भुगतान', hl: 'Total Bhugtan' },
  total_jobs_label: { en: 'Jobs', hi: 'कार्य', hl: 'Kaam' },
  customer_details: { en: 'Customer Details', hi: 'ग्राहक विवरण', hl: 'Grahak ki Details' },
  deactivate_customer: { en: 'Deactivate Customer', hi: 'ग्राहक निष्क्रिय करें', hl: 'Grahak Hatao' },
  customer_saved: { en: 'Customer saved', hi: 'ग्राहक सेव हो गया', hl: 'Grahak Save Ho Gaya' },
  phone: { en: 'Phone', hi: 'फ़ोन', hl: 'Phone' },
  village: { en: 'Village', hi: 'गाँव', hl: 'Gaon' },

  // ── Vehicles ──────────────────────────────────────────────────────────────
  vehicles: { en: 'Vehicles', hi: 'वाहन', hl: 'Gaadiyan' },
  vehicle: { en: 'Vehicle', hi: 'वाहन', hl: 'Gaadi' },
  add_vehicle: { en: 'Add Vehicle', hi: 'वाहन जोड़ें', hl: 'Gaadi Jodo' },
  edit_vehicle: { en: 'Edit Vehicle', hi: 'वाहन संपादित करें', hl: 'Gaadi Edit Karein' },
  vehicle_name: { en: 'Vehicle Name', hi: 'वाहन का नाम', hl: 'Gaadi ka Naam' },
  reg_number: { en: 'Reg. Number', hi: 'पंजीकरण संख्या', hl: 'Reg. Number' },
  make: { en: 'Make', hi: 'ब्रांड', hl: 'Brand' },
  model: { en: 'Model', hi: 'मॉडल', hl: 'Model' },
  year: { en: 'Year', hi: 'वर्ष', hl: 'Saal' },
  no_vehicles: { en: 'No vehicles found', hi: 'कोई वाहन नहीं मिला', hl: 'Koi Gaadi Nahi Mili' },
  total_income: { en: 'Total Income', hi: 'कुल आय', hl: 'Total Kamaai' },
  total_fuel: { en: 'Total Fuel', hi: 'कुल ईंधन', hl: 'Total Diesel' },
  total_expenses_label: { en: 'Expenses', hi: 'खर्च', hl: 'Kharch' },
  total_depth: { en: 'Total Depth', hi: 'कुल गहराई', hl: 'Total Gehrai' },
  vehicle_details: { en: 'Vehicle Details', hi: 'वाहन विवरण', hl: 'Gaadi ki Details' },

  // ── Borewell Jobs ─────────────────────────────────────────────────────────
  borewell_jobs: { en: 'Borewell Jobs', hi: 'बोरवेल कार्य', hl: 'Borewell Kaam' },
  add_borewell: { en: 'Add New Borewell', hi: 'नया बोरवेल जोड़ें', hl: 'Naya Borewell Jodo' },
  job_number: { en: 'Job Number', hi: 'कार्य संख्या', hl: 'Kaam Number' },
  job_date: { en: 'Job Date', hi: 'कार्य तिथि', hl: 'Kaam ki Tarikh' },
  location: { en: 'Location', hi: 'स्थान', hl: 'Jagah' },
  total_depth: { en: 'Total Depth', hi: 'कुल गहराई', hl: 'Total Gehrai' },
  water_depth: { en: 'Water Depth', hi: 'पानी की गहराई', hl: 'Paani ki Gehrai' },
  water_found_depth: { en: 'Water Found Depth (ft)', hi: 'पानी मिलने की गहराई (फीट)', hl: 'Paani Milne ki Gehrai (ft)' },
  casing_depth: { en: 'Casing Depth', hi: 'केसिंग गहराई', hl: 'Casing Gehrai' },
  drilling_start_date: { en: 'Drilling Start Date', hi: 'ड्रिलिंग शुरू तिथि', hl: 'Drilling Start Date' },
  completion_date: { en: 'Completion Date', hi: 'पूर्ण होने की तिथि', hl: 'Completion Date' },
  no_jobs: { en: 'No jobs found', hi: 'कोई कार्य नहीं मिला', hl: 'Koi Kaam Nahi Mila' },
  search_jobs: { en: 'Search jobs...', hi: 'कार्य खोजें...', hl: 'Kaam dhundho...' },
  update_status: { en: 'Update Status', hi: 'स्थिति अपडेट करें', hl: 'Status Update Karein' },
  change_vehicle: { en: 'Change Vehicle', hi: 'वाहन बदलें', hl: 'Gaadi Badlo' },
  update_measurements: { en: 'Update Measurements', hi: 'माप अपडेट करें', hl: 'Naap Update Karein' },
  create_invoice: { en: 'Create Invoice', hi: 'बिल बनाएँ', hl: 'Bill Banao' },
  drilling_info: { en: 'Drilling Info', hi: 'खुदाई जानकारी', hl: 'Drilling Info' },
  rate_charges: { en: 'Rate & Charges', hi: 'दर और शुल्क', hl: 'Rate aur Charge' },
  materials: { en: 'Materials', hi: 'सामग्री', hl: 'Samaan' },
  booking_date: { en: 'Booking Date', hi: 'बुकिंग तिथि', hl: 'Booking ki Tarikh' },
  site_location: { en: 'Site Location', hi: 'साइट स्थान', hl: 'Site ki Jagah' },
  borewell_depth: { en: 'Borewell Depth', hi: 'बोरवेल गहराई', hl: 'Borewell Gehrai' },
  job_details: { en: 'Job Details', hi: 'कार्य विवरण', hl: 'Kaam ki Details' },
  invoice: { en: 'Invoice', hi: 'बिल / चालान', hl: 'Invoice / Bill' },
  driver: { en: 'Driver', hi: 'चालक', hl: 'Driver' },
  select_customer: { en: 'Select Customer', hi: 'ग्राहक चुनें', hl: 'Grahak Chuno' },
  select_vehicle: { en: 'Select Vehicle', hi: 'वाहन चुनें', hl: 'Gaadi Chuno' },
  select_driver: { en: 'Select Driver', hi: 'चालक चुनें', hl: 'Driver Chuno' },
  new_customer: { en: 'New Customer', hi: 'नया ग्राहक', hl: 'Naya Grahak' },
  existing_customer: { en: 'Existing Customer', hi: 'पुराना ग्राहक', hl: 'Purana Grahak' },
  rate_mode: { en: 'Rate Mode', hi: 'दर प्रकार', hl: 'Rate Mode' },
  single_rate: { en: 'Single Rate', hi: 'एकल दर', hl: 'Single Rate' },
  multiple_slabs: { en: 'Multiple Slabs', hi: 'कई स्लैब', hl: 'Multiple Slabs' },
  manual_amount: { en: 'Manual Amount', hi: 'मैन्युअल राशि', hl: 'Manual Amount' },
  rate_per_foot: { en: 'Rate per Foot (₹)', hi: 'प्रति फुट दर (₹)', hl: 'Rate per Foot (₹)' },
  rate_per_ft: { en: 'Rate/Ft (₹)', hi: 'दर/फुट (₹)', hl: 'Rate/Ft (₹)' },
  drilling_amount: { en: 'Drilling Amount', hi: 'खुदाई राशि', hl: 'Drilling Amount' },
  save_details: { en: 'Save Details', hi: 'विवरण सेव करें', hl: 'Details Save Karein' },
  add_row: { en: '+ Add Row', hi: '+ पंक्ति जोड़ें', hl: '+ Row Jodo' },
  add_slab: { en: '+ Add Slab', hi: '+ स्लैब जोड़ें', hl: '+ Slab Jodo' },
  from_ft: { en: 'From (ft)', hi: 'से (फुट)', hl: 'Se (ft)' },
  to_ft: { en: 'To (ft)', hi: 'तक (फुट)', hl: 'Tak (ft)' },
  rate_ft: { en: 'Rate/Ft (₹)', hi: 'दर/फुट (₹)', hl: 'Rate/Ft (₹)' },
  custom_drilling_amount: { en: 'Custom Drilling Amount', hi: 'कस्टम खुदाई राशि', hl: 'Custom Drilling Amount' },
  item_name: { en: 'Item Name', hi: 'वस्तु का नाम', hl: 'Item ka Naam' },
  qty_ft: { en: 'Qty/Ft', hi: 'मात्रा/फुट', hl: 'Qty/Ft' },
  quantity: { en: 'Qty/Ft', hi: 'मात्रा/फुट', hl: 'Quantity/Ft' },
  unit: { en: 'Unit', hi: 'इकाई', hl: 'Unit' },
  rate: { en: 'Rate (₹)', hi: 'दर (₹)', hl: 'Rate (₹)' },
  amount: { en: 'Amount (₹)', hi: 'राशि (₹)', hl: 'Amount (₹)' },
  discount: { en: 'Discount (₹)', hi: 'छूट (₹)', hl: 'Discount (₹)' },
  grand_total: { en: 'Grand Total', hi: 'कुल योग', hl: 'Grand Total' },
  drilling_completed: {
    en: 'Drilling completed! Generate the invoice for this customer.',
    hi: 'खुदाई पूरी! ग्राहक के लिए बिल बनाएँ।',
    hl: 'Drilling poori! Is grahak ka bill banao.'
  },

  // ── Fuel ─────────────────────────────────────────────────────────────────
  fuel: { en: 'Fuel', hi: 'ईंधन', hl: 'Diesel' },
  fuel_management: { en: 'Fuel Management', hi: 'ईंधन प्रबंधन', hl: 'Diesel Management' },
  add_fuel_entry: { en: 'Add Fuel Entry', hi: 'ईंधन प्रविष्टि जोड़ें', hl: 'Diesel Entry Jodo' },
  fuel_entries: { en: 'Fuel Entries', hi: 'ईंधन प्रविष्टियाँ', hl: 'Diesel Entries' },
  fuel_suppliers: { en: 'Fuel Suppliers', hi: 'ईंधन आपूर्तिकर्ता', hl: 'Diesel Suppliers' },
  supplier: { en: 'Supplier', hi: 'आपूर्तिकर्ता', hl: 'Supplier' },
  add_supplier: { en: 'Add Supplier', hi: 'सप्लायर जोड़ें', hl: 'Supplier Jodo' },
  quantity_litres: { en: 'Quantity (Litres)', hi: 'मात्रा (लीटर)', hl: 'Quantity (Litre)' },
  rate_per_litre: { en: 'Rate per Litre (₹)', hi: 'प्रति लीटर दर (₹)', hl: 'Rate per Litre (₹)' },
  total_amount: { en: 'Total Amount (₹)', hi: 'कुल राशि (₹)', hl: 'Total Amount (₹)' },
  payment_type: { en: 'Payment Type', hi: 'भुगतान प्रकार', hl: 'Payment Type' },
  cash: { en: 'Cash', hi: 'नकद', hl: 'Cash' },
  credit: { en: 'Credit', hi: 'उधार', hl: 'Udhar' },
  date: { en: 'Date', hi: 'तिथि', hl: 'Tarikh' },
  entry_date: { en: 'Entry Date', hi: 'प्रविष्टि तिथि', hl: 'Entry ki Tarikh' },
  search_fuel: { en: 'Search fuel entries...', hi: 'ईंधन खोजें...', hl: 'Diesel dhundho...' },
  no_fuel: { en: 'No fuel entries', hi: 'कोई ईंधन प्रविष्टि नहीं', hl: 'Koi Diesel Entry Nahi' },
  ledger: { en: 'Ledger', hi: 'खाता', hl: 'Khata' },
  total_debit: { en: 'Total Debit', hi: 'कुल उधार', hl: 'Total Udhar' },
  total_credit: { en: 'Total Credit', hi: 'कुल जमा', hl: 'Total Jama' },
  add_payment: { en: 'Add Payment', hi: 'भुगतान जोड़ें', hl: 'Bhugtan Jodo' },
  payment_date: { en: 'Payment Date', hi: 'भुगतान तिथि', hl: 'Bhugtan ki Tarikh' },
  payment_mode: { en: 'Payment Mode', hi: 'भुगतान तरीका', hl: 'Payment ka Tarika' },
  online: { en: 'Online', hi: 'ऑनलाइन', hl: 'Online' },
  cheque: { en: 'Cheque', hi: 'चेक', hl: 'Cheque' },
  upi: { en: 'UPI', hi: 'यूपीआई', hl: 'UPI' },
  bank_transfer: { en: 'Bank Transfer', hi: 'बैंक ट्रांसफर', hl: 'Bank Transfer' },
  settled: { en: 'Settled', hi: 'तय हो गया', hl: 'Settled' },
  advance: { en: 'Advance', hi: 'अग्रिम', hl: 'Advance' },
  balance: { en: 'Balance', hi: 'शेष', hl: 'Balance' },
  due: { en: 'Due', hi: 'बकाया', hl: 'Baaki' },
  no_suppliers_yet: { en: 'No suppliers added yet. Click "Add Supplier" to get started.', hi: 'कोई सप्लायर नहीं जोड़ा गया। "सप्लायर जोड़ें" पर क्लिक करें।', hl: 'Koi supplier nahi joda. "Supplier Jodo" par click karein.' },
  total_outstanding_suppliers: { en: 'Total Outstanding to Suppliers', hi: 'सप्लायर्स को कुल बकाया', hl: 'Suppliers ko Total Baaki' },
  view_account_record_payment: { en: 'View Account & Record Payment', hi: 'खाता देखें और भुगतान दर्ज करें', hl: 'Account Dekho & Bhugtan Likhon' },
  supplier_name: { en: 'Supplier Name', hi: 'सप्लायर का नाम', hl: 'Supplier ka Naam' },
  supplier_name_placeholder: { en: 'Petrol pump / supplier name', hi: 'पेट्रोल पंप / सप्लायर का नाम', hl: 'Petrol pump / supplier naam' },
  contact_number: { en: 'Contact Number', hi: 'संपर्क नंबर', hl: 'Contact Number' },
  phone_number: { en: 'Phone number', hi: 'फ़ोन नंबर', hl: 'Phone number' },
  address_location: { en: 'Address / location', hi: 'पता / स्थान', hl: 'Address / jagah' },

  // ── Inventory ────────────────────────────────────────────────────────────
  pipe_inventory: { en: 'Pipe Inventory', hi: 'पाइप स्टॉक', hl: 'Pipe Stock' },
  stock_summary: { en: 'Stock Summary', hi: 'स्टॉक सारांश', hl: 'Stock Summary' },
  add_stock: { en: 'Add Stock', hi: 'स्टॉक जोड़ें', hl: 'Stock Jodo' },
  transfer_pipes: { en: 'Transfer Pipes', hi: 'पाइप स्थानांतरित करें', hl: 'Pipe Transfer Karo' },
  transactions: { en: 'Transactions', hi: 'लेनदेन', hl: 'Transactions' },
  pipe_type: { en: 'Pipe Type', hi: 'पाइप प्रकार', hl: 'Pipe Type' },
  category: { en: 'Category', hi: 'श्रेणी', hl: 'Category' },
  size: { en: 'Size', hi: 'आकार', hl: 'Size' },
  stock: { en: 'Stock', hi: 'स्टॉक', hl: 'Stock' },
  total_stock: { en: 'Total Stock', hi: 'कुल स्टॉक', hl: 'Total Stock' },
  vehicle_stock: { en: 'Vehicle Stock', hi: 'वाहन स्टॉक', hl: 'Gaadi ka Stock' },
  from_vehicle: { en: 'From Vehicle', hi: 'किस वाहन से', hl: 'Kis Gaadi se' },
  to_vehicle: { en: 'To Vehicle', hi: 'किस वाहन को', hl: 'Kis Gaadi ko' },
  no_stock: { en: 'No stock found', hi: 'कोई स्टॉक नहीं', hl: 'Koi Stock Nahi' },
  purchase: { en: 'Purchase', hi: 'खरीद', hl: 'Kharidi' },
  transfer: { en: 'Transfer', hi: 'स्थानांतरण', hl: 'Transfer' },
  job_issue: { en: 'Job Issue', hi: 'कार्य आवंटन', hl: 'Kaam Issue' },
  return_stock: { en: 'Return', hi: 'वापसी', hl: 'Wapas' },

  // ── Billing & Invoices ───────────────────────────────────────────────────
  billing: { en: 'Billing & Invoices', hi: 'बिलिंग और चालान', hl: 'Billing aur Invoice' },
  invoices: { en: 'Invoices', hi: 'चालान', hl: 'Invoices' },
  invoice_number: { en: 'Invoice Number', hi: 'चालान संख्या', hl: 'Invoice Number' },
  invoice_date: { en: 'Invoice Date', hi: 'चालान तिथि', hl: 'Invoice ki Tarikh' },
  basic_amount: { en: 'Basic Amount', hi: 'मूल राशि', hl: 'Basic Amount' },
  additional_charges: { en: 'Additional Charges', hi: 'अतिरिक्त शुल्क', hl: 'Extra Charges' },
  final_amount: { en: 'Final Amount', hi: 'अंतिम राशि', hl: 'Final Amount' },
  amount_paid: { en: 'Amount Paid', hi: 'दी गई राशि', hl: 'Diya Gaya Amount' },
  balance_due: { en: 'Balance Due', hi: 'बकाया राशि', hl: 'Baaki Rakam' },
  total_invoices: { en: 'Total Invoices', hi: 'कुल चालान', hl: 'Total Invoices' },
  total_billed_label: { en: 'Total Billed', hi: 'कुल बिल', hl: 'Total Bill' },
  search_billing: { en: 'Search by customer or invoice...', hi: 'ग्राहक या चालान खोजें...', hl: 'Grahak ya Invoice dhundho...' },
  no_invoices: { en: 'No invoices found', hi: 'कोई चालान नहीं मिला', hl: 'Koi Invoice Nahi Mila' },
  depth_feet: { en: 'Total Depth (feet)', hi: 'कुल गहराई (फुट)', hl: 'Total Gehrai (feet)' },
  drilling_material: { en: 'Drilling & Material Charges', hi: 'खुदाई और सामग्री शुल्क', hl: 'Drilling aur Material Charges' },
  invoice_summary: { en: 'Invoice Summary', hi: 'बिल सारांश', hl: 'Invoice Summary' },
  final_invoice_amount: { en: 'Final Invoice Amount', hi: 'अंतिम बिल राशि', hl: 'Final Bill Amount' },
  create_invoice_btn: { en: 'Create Invoice', hi: 'बिल बनाएँ', hl: 'Bill Banao' },
  invoice_details: { en: 'Invoice Details', hi: 'चालान विवरण', hl: 'Invoice ki Details' },
  record_payment: { en: 'Record Payment', hi: 'भुगतान दर्ज करें', hl: 'Bhugtan Record Karo' },
  payment_history: { en: 'Payment History', hi: 'भुगतान इतिहास', hl: 'Bhugtan History' },
  line_items: { en: 'Line Items', hi: 'विवरण सूची', hl: 'Item Details' },

  // ── Payments ─────────────────────────────────────────────────────────────
  payments: { en: 'Payments', hi: 'भुगतान', hl: 'Bhugtan' },
  add_payment_btn: { en: 'Add Payment', hi: 'भुगतान जोड़ें', hl: 'Bhugtan Jodo' },
  payment_amount: { en: 'Payment Amount (₹)', hi: 'भुगतान राशि (₹)', hl: 'Bhugtan Amount (₹)' },
  no_payments: { en: 'No payments found', hi: 'कोई भुगतान नहीं', hl: 'Koi Bhugtan Nahi' },
  search_payments: { en: 'Search payments...', hi: 'भुगतान खोजें...', hl: 'Bhugtan dhundho...' },
  payment_recorded: { en: 'Payment recorded', hi: 'भुगतान दर्ज हो गया', hl: 'Bhugtan Record Ho Gaya' },

  // ── Expenses ─────────────────────────────────────────────────────────────
  expenses: { en: 'Expenses', hi: 'खर्च', hl: 'Kharch' },
  add_expense: { en: 'Add Expense', hi: 'खर्च जोड़ें', hl: 'Kharch Jodo' },
  expense_date: { en: 'Expense Date', hi: 'खर्च तिथि', hl: 'Kharch ki Tarikh' },
  description: { en: 'Description', hi: 'विवरण', hl: 'Description' },
  expense_category: { en: 'Expense Category', hi: 'खर्च श्रेणी', hl: 'Kharch Category' },
  no_expenses: { en: 'No expenses found', hi: 'कोई खर्च नहीं', hl: 'Koi Kharch Nahi' },
  search_expenses: { en: 'Search expenses...', hi: 'खर्च खोजें...', hl: 'Kharch dhundho...' },
  expense_added: { en: 'Expense added', hi: 'खर्च जोड़ा गया', hl: 'Kharch Jod Diya' },

  // ── Reports ───────────────────────────────────────────────────────────────
  reports: { en: 'Reports', hi: 'रिपोर्ट', hl: 'Reports' },
  report_summary: { en: 'Report Summary', hi: 'रिपोर्ट सारांश', hl: 'Report Summary' },
  date_range: { en: 'Date Range', hi: 'तिथि सीमा', hl: 'Date Range' },
  from_date: { en: 'From Date', hi: 'शुरुआत तिथि', hl: 'Shuru ki Tarikh' },
  to_date: { en: 'To Date', hi: 'समाप्ति तिथि', hl: 'Khatam ki Tarikh' },
  generate_report: { en: 'Generate Report', hi: 'रिपोर्ट बनाएँ', hl: 'Report Banao' },
  profit_loss: { en: 'Profit & Loss', hi: 'लाभ और हानि', hl: 'Profit aur Loss' },
  revenue: { en: 'Revenue', hi: 'आय', hl: 'Kamaai' },
  job_summary: { en: 'Job Summary', hi: 'कार्य सारांश', hl: 'Kaam Summary' },
  fuel_summary: { en: 'Fuel Summary', hi: 'ईंधन सारांश', hl: 'Diesel Summary' },
  expense_summary: { en: 'Expense Summary', hi: 'खर्च सारांश', hl: 'Kharch Summary' },

  // ── Settings ─────────────────────────────────────────────────────────────
  settings: { en: 'Settings', hi: 'सेटिंग्स', hl: 'Settings' },
  my_profile: { en: 'My Profile', hi: 'मेरी प्रोफ़ाइल', hl: 'Meri Profile' },
  profile_subtitle: { en: 'Your account information', hi: 'आपकी खाता जानकारी', hl: 'Aapki Account Info' },
  full_name: { en: 'Full Name', hi: 'पूरा नाम', hl: 'Poora Naam' },
  email: { en: 'Email', hi: 'ईमेल', hl: 'Email' },
  role: { en: 'Role', hi: 'भूमिका', hl: 'Role' },
  categories: { en: 'Categories', hi: 'श्रेणियाँ', hl: 'Categories' },
  expense_categories: { en: 'Expense Categories', hi: 'खर्च श्रेणियाँ', hl: 'Kharch Categories' },
  manage_categories: { en: 'Manage expense categories', hi: 'खर्च श्रेणियाँ प्रबंधित करें', hl: 'Kharch Categories Manage Karo' },
  users: { en: 'Users', hi: 'उपयोगकर्ता', hl: 'Users' },
  system_users: { en: 'System Users', hi: 'सिस्टम उपयोगकर्ता', hl: 'System Users' },
  manage_users: { en: 'Manage user accounts', hi: 'उपयोगकर्ता खाते प्रबंधित करें', hl: 'User Accounts Manage Karo' },
  add_user: { en: 'Add User', hi: 'उपयोगकर्ता जोड़ें', hl: 'User Jodo' },
  add_category: { en: 'Add Category', hi: 'श्रेणी जोड़ें', hl: 'Category Jodo' },
  category_name: { en: 'Category Name', hi: 'श्रेणी का नाम', hl: 'Category ka Naam' },
  navigation: { en: 'Navigation', hi: 'नेविगेशन', hl: 'Navigation' },
  nav_layout: { en: 'Navigation Layout', hi: 'नेविगेशन लेआउट', hl: 'Navigation Layout' },
  sidebar_nav: { en: 'Sidebar Navigation', hi: 'साइडबार नेविगेशन', hl: 'Sidebar Navigation' },
  bottom_nav: { en: 'Bottom Navigation', hi: 'नीचे नेविगेशन', hl: 'Neeche Navigation' },
  language: { en: 'Language', hi: 'भाषा', hl: 'Bhasha' },
  language_pref: { en: 'Language Preferences', hi: 'भाषा प्राथमिकताएँ', hl: 'Bhasha Preferences' },
  language_desc: {
    en: 'Choose your preferred language for the application interface.',
    hi: 'एप्लिकेशन इंटरफ़ेस के लिए अपनी पसंदीदा भाषा चुनें।',
    hl: 'App ke liye apni pasand ki bhasha chuno.'
  },
  backup_restore: { en: 'Backup & Restore', hi: 'बैकअप और रिस्टोर', hl: 'Backup & Restore' },

  // ── Empty States ─────────────────────────────────────────────────────────
  no_data: { en: 'No data found', hi: 'कोई डेटा नहीं मिला', hl: 'Koi Data Nahi Mila' },
  get_started: { en: 'Get started by adding one.', hi: 'एक जोड़कर शुरू करें।', hl: 'Pehla ek jodo aur shuru karo.' },

  // ── Toast / Notifications ────────────────────────────────────────────────
  saved_success: { en: 'Saved successfully', hi: 'सफलतापूर्वक सेव हुआ', hl: 'Save Ho Gaya' },
  updated_success: { en: 'Updated successfully', hi: 'सफलतापूर्वक अपडेट हुआ', hl: 'Update Ho Gaya' },
  deleted_success: { en: 'Deleted successfully', hi: 'सफलतापूर्वक हटाया गया', hl: 'Delete Ho Gaya' },
  error_occurred: { en: 'An error occurred', hi: 'कोई त्रुटि हुई', hl: 'Error Aa Gaya' },
  name_required: { en: 'Name is required', hi: 'नाम आवश्यक है', hl: 'Naam zaroori hai' },
  mobile_required: { en: 'Name and mobile are required', hi: 'नाम और मोबाइल आवश्यक हैं', hl: 'Naam aur Mobile zaroori hai' },
  invalid_mobile: { en: 'Enter a valid 10-digit mobile number', hi: '10 अंकों का सही मोबाइल नंबर दर्ज करें', hl: '10 ank ka sahi mobile number dalo' },

  // ── Misc / Common Labels ─────────────────────────────────────────────────
  address: { en: 'Address', hi: 'पता', hl: 'Address' },
  contact: { en: 'Contact', hi: 'संपर्क', hl: 'Contact' },
  active: { en: 'Active', hi: 'सक्रिय', hl: 'Active' },
  inactive: { en: 'Inactive', hi: 'निष्क्रिय', hl: 'Inactive' },
  actions: { en: 'Actions', hi: 'कार्रवाई', hl: 'Actions' },
  total: { en: 'Total', hi: 'कुल', hl: 'Total' },
  subtotal: { en: 'Subtotal', hi: 'उप-योग', hl: 'Subtotal' },
  per_foot: { en: 'per foot', hi: 'प्रति फुट', hl: 'per foot' },
  feet: { en: 'feet', hi: 'फुट', hl: 'feet' },
  litres: { en: 'litres', hi: 'लीटर', hl: 'litre' },
  pieces: { en: 'pcs', hi: 'नग', hl: 'pcs' },
  password: { en: 'Password', hi: 'पासवर्ड', hl: 'Password' },
  sign_in: { en: 'Sign In', hi: 'साइन इन करें', hl: 'Sign In Karein' },
  sign_in_subtitle: { en: 'Sign in to your Borwell account', hi: 'अपने बोरवेल खाते में साइन इन करें', hl: 'Apne Borwell account mein sign in karo' },
  welcome_back: { en: 'Welcome back', hi: 'वापस आने पर स्वागत', hl: 'Wapas Aaye, Welcome' },
  page_not_found: { en: 'Page Not Found', hi: 'पृष्ठ नहीं मिला', hl: 'Page Nahi Mila' },
  booking_ref: { en: 'Booking Date', hi: 'बुकिंग तिथि', hl: 'Booking ki Tarikh' },
}

// ─── Translation Function ─────────────────────────────────────────────────────
let _currentLang = 'en'

export function setCurrentLang(lang) {
  _currentLang = lang
}

export function getCurrentLang() {
  return _currentLang
}

/**
 * Translate a key into the current language.
 * Falls back to English if key or translation is missing.
 */
export function t(key, lang) {
  const useLang = lang || _currentLang
  const entry = translations[key]
  if (!entry) return key  // key not found — return raw key as fallback
  return entry[useLang] || entry['en'] || key
}

// ─── Status Badge Labels (translated) ────────────────────────────────────────
export function getJobStatusLabel(status, lang) {
  const useLang = lang || _currentLang
  const statusKeys = {
    pending: 'pending',
    vehicle_assigned: 'vehicle_assigned',
    dispatched: 'dispatched',
    in_progress: 'in_progress',
    completed: 'completed',
    invoice_generated: 'invoice_generated',
    partially_paid: 'partially_paid',
    fully_paid: 'fully_paid',
    cancelled: 'cancelled',
  }
  const key = statusKeys[status]
  if (!key) return status || 'Unknown'
  return t(key, useLang)
}

export function getInvoiceStatusLabel(status, lang) {
  const useLang = lang || _currentLang
  const statusKeys = {
    unpaid: 'unpaid',
    partially_paid: 'partially_paid',
    partial: 'partially_paid',
    paid: 'paid',
  }
  const key = statusKeys[status]
  if (!key) return status || 'Unknown'
  return t(key, useLang)
}
