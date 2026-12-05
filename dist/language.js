'use strict';

const tamil = new Map(Object.entries({
  'Property management': 'சொத்து மேலாண்மை',
  'Manage units, leases, rent bills and deposits.': 'குடியிருப்புகள், வாடகை ஒப்பந்தங்கள், கட்டணங்கள் மற்றும் வைப்புத்தொகைகளை நிர்வகிக்கவும்.',
  'Add property': 'சொத்தைச் சேர்', 'Property name': 'சொத்தின் பெயர்', 'Property type': 'சொத்து வகை',
  'standalone': 'தனி வீடு', 'apartment': 'அடுக்குமாடி', 'commercial': 'வணிகச் சொத்து',
  'Address': 'முகவரி', 'Add a property to set up units and leases.': 'குடியிருப்புகள் மற்றும் ஒப்பந்தங்களை அமைக்க ஒரு சொத்தைச் சேர்க்கவும்.',
  'Add unit': 'குடியிருப்பைச் சேர்', 'Block': 'கட்டிடப் பிரிவு', 'Floor': 'தளம்', 'Unit code': 'குடியிருப்புக் குறியீடு',
  'Add lease': 'ஒப்பந்தத்தைச் சேர்', 'Unit': 'குடியிருப்பு', 'Tenant name': 'வாடகைதாரர் பெயர்',
  'Start date': 'தொடக்க தேதி', 'End date': 'முடிவு தேதி', 'Monthly rent (₹)': 'மாத வாடகை (₹)',
  'Agreed deposit (₹)': 'ஒப்பந்த வைப்புத்தொகை (₹)', 'Due day': 'செலுத்த வேண்டிய நாள்',
  'Rent billed': 'விதிக்கப்பட்ட வாடகை', 'Rent collected': 'வசூலித்த வாடகை',
  'Rent outstanding': 'வாடகை நிலுவை', 'Deposits held': 'கையிருப்பு வைப்புத்தொகை',
  'Units': 'குடியிருப்புகள்', 'Occupancy': 'குடியிருப்பு நிலை', 'Occupied': 'குடியிருப்பில் உள்ளனர்', 'Vacant': 'காலியாக உள்ளது',
  'Leases': 'வாடகை ஒப்பந்தங்கள்', 'Unit and tenant': 'குடியிருப்பும் வாடகைதாரரும்',
  'Lease dates': 'ஒப்பந்தத் தேதிகள்', 'Deposit held': 'கையிருப்பு வைப்புத்தொகை', 'Actions': 'செயல்கள்',
  'Change status': 'நிலையை மாற்று', 'Issue rent bill': 'வாடகைக் கட்டணத்தை உருவாக்கு',
  'Record deposit event': 'வைப்புத்தொகைப் பதிவைச் சேர்', 'Deposit event': 'வைப்புத்தொகை நடவடிக்கை',
  'receipt': 'வரவு', 'refund': 'திருப்பிச் செலுத்துதல்', 'Billing month': 'கட்டண மாதம்',
  'Rent bills': 'வாடகைக் கட்டணங்கள்', 'Due date': 'கடைசி தேதி', 'Billed': 'விதிக்கப்பட்ட தொகை',
  'Outstanding': 'நிலுவை', 'Overdue': 'கெடு கடந்தது', 'Record payment': 'செலுத்திய தொகையைப் பதிவு செய்',
  'Rent payments': 'செலுத்திய வாடகை', 'Payment reference': 'பரிவர்த்தனை குறிப்பு',
  'Deposit history': 'வைப்புத்தொகை வரலாறு', 'No records yet.': 'இதுவரை பதிவுகள் இல்லை.', 'Save': 'சேமி',
  'DRAFT': 'வரைவு', 'ACTIVE': 'செயலில்', 'NOTICE': 'அறிவிப்பு', 'MOVE_OUT_PENDING': 'வெளியேற்றம் நிலுவை',
  'SETTLEMENT_PENDING': 'கணக்குத் தீர்வு நிலுவை', 'CLOSED': 'முடிக்கப்பட்டது', 'CANCELLED': 'ரத்து செய்யப்பட்டது',
  'ISSUED': 'வழங்கப்பட்டது', 'PART_PAID': 'பகுதி செலுத்தப்பட்டது', 'PAID': 'செலுத்தப்பட்டது',
  'Family': 'குடும்பம்', 'Entertainment': 'பொழுதுபோக்கு', 'Bank charges': 'வங்கிக் கட்டணங்கள்',
  'Security': 'பாதுகாப்பு', 'Landscaping': 'தோட்டப் பராமரிப்பு', 'Capital Improvements': 'மூலதன மேம்பாடுகள்',
  'The property records could not be loaded.': 'சொத்துப் பதிவுகளை ஏற்ற முடியவில்லை.',
  'Enter a name or code of up to 120 characters.': '120 எழுத்துகளுக்குள் பெயர் அல்லது குறியீட்டை உள்ளிடவும்.',
  'Enter a valid date.': 'செல்லுபடியாகும் தேதியை உள்ளிடவும்.',
  'Enter an amount with up to two decimal places.': 'இரண்டு தசம இடங்கள் வரை உள்ள தொகையை உள்ளிடவும்.',
  'Enter a positive amount.': 'பூஜ்ஜியத்தைவிட அதிகமான தொகையை உள்ளிடவும்.',
  'Select an existing record.': 'ஏற்கெனவே உள்ள பதிவைத் தேர்ந்தெடுக்கவும்.',
  'Select a property type.': 'சொத்து வகையைத் தேர்ந்தெடுக்கவும்.',
  'This unit code already exists in the property.': 'இந்தச் சொத்தில் இக்குடியிருப்புக் குறியீடு ஏற்கெனவே உள்ளது.',
  'The end date must be on or after the start date.': 'முடிவு தேதி தொடக்க தேதிக்கு முன் இருக்கக் கூடாது.',
  'Enter a due day from 1 to 31.': '1 முதல் 31 வரையிலான நாளை உள்ளிடவும்.',
  'This lease transition is unavailable.': 'ஒப்பந்த நிலையை இவ்வாறு மாற்ற முடியாது.',
  'An active lease already covers these dates.': 'இந்தத் தேதிகளில் ஏற்கெனவே ஒரு ஒப்பந்தம் செயல்பாட்டில் உள்ளது.',
  'Refund the remaining deposit before closing.': 'முடிப்பதற்கு முன் மீதமுள்ள வைப்புத்தொகையைத் திருப்பிச் செலுத்தவும்.',
  'Rent bills require an active lease workflow.': 'வாடகைக் கட்டணத்திற்கு செயல்பாட்டிலுள்ள ஒப்பந்தம் தேவை.',
  'Choose a month within the lease dates.': 'ஒப்பந்தக் காலத்திற்குள் ஒரு மாதத்தைத் தேர்ந்தெடுக்கவும்.',
  'A rent bill already exists for this lease and month.': 'இந்த ஒப்பந்தத்திற்கும் மாதத்திற்கும் கட்டணம் ஏற்கெனவே உள்ளது.',
  'A payment with this reference already exists for the payer.': 'இந்தக் குறிப்புடன் ஒரு கட்டணம் ஏற்கெனவே பதிவாகியுள்ளது.',
  'Payment exceeds the outstanding amount.': 'செலுத்தும் தொகை நிலுவையை விட அதிகம்.',
  'Deposit events require an active lease workflow.': 'வைப்புத்தொகையைப் பதிவு செய்ய செயல்பாட்டிலுள்ள ஒப்பந்தம் தேவை.',
  'Select a deposit event.': 'வைப்புத்தொகை நடவடிக்கையைத் தேர்ந்தெடுக்கவும்.',
  'Refund exceeds the deposit balance.': 'திருப்பித் தரும் தொகை வைப்புத்தொகை இருப்பை விட அதிகம்.',
  'Receipt exceeds the agreed deposit.': 'வரவு ஒப்பந்த வைப்புத்தொகையை விட அதிகம்.',
  'This action is unavailable.': 'இந்தச் செயல் தற்போது கிடைக்கவில்லை.',
  'Sign in again to save.': 'சேமிக்க மீண்டும் உள்நுழையவும்.',
  'Sign in to property server': 'சொத்து சேவையகத்தில் உள்நுழை',
  'Create property server account': 'சொத்து சேவையகக் கணக்கை உருவாக்கு',
  'Disconnect property server': 'சொத்து சேவையகத்திலிருந்து வெளியேறு',
  'Import browser property records': 'உலாவியிலுள்ள சொத்துப் பதிவுகளை இறக்குமதி செய்',
  'Open HomeLedger using the property server.': 'சொத்து சேவையகம் வழியாக HomeLedger-ஐத் திறக்கவும்.',
  'Sign in to the property server.': 'சொத்து சேவையகத்தில் உள்நுழையவும்.',
  'Import requires an empty property workspace.': 'இறக்குமதி செய்ய, சொத்துப் பதிவுகள் இல்லாத பணியிடம் தேவை.',
  'Enter a valid email and a password of 8 to 256 characters.': 'செல்லுபடியாகும் மின்னஞ்சலையும் 8 முதல் 256 எழுத்துகள் கொண்ட கடவுச்சொல்லையும் உள்ளிடவும்.',
  'Maintenance Reports': 'பராமரிப்பு அறிக்கைகள்',
  'Maintenance Report': 'பராமரிப்பு அறிக்கை',
  'Download all reports as PDF': 'அனைத்து அறிக்கைகளையும் PDF ஆகப் பதிவிறக்கு',
  'Add a Property subcategory to create maintenance reports.': 'பராமரிப்பு அறிக்கைகளை உருவாக்க ஒரு சொத்துத் துணைப்பிரிவைச் சேர்க்கவும்.',
  'Repair cost': 'பழுதுபார்ப்புச் செலவு',
  'Linked paid expense': 'இணைக்கப்பட்ட செலவு',
  'The maintenance report PDF could not be downloaded.': 'பராமரிப்பு அறிக்கை PDF ஐப் பதிவிறக்க முடியவில்லை.',
  'Track repairs and follow-up for each property.': 'ஒவ்வொரு சொத்தின் பழுதுகளையும் அடுத்த நடவடிக்கைகளையும் கண்காணிக்கவும்.',
  'House 1': 'வீடு 1', 'House 2': 'வீடு 2', 'House 3': 'வீடு 3',
  'New Maintenance Report': 'புதிய பராமரிப்பு அறிக்கை', 'Edit Maintenance Report': 'பராமரிப்பு அறிக்கையைத் திருத்து',
  'Report title': 'அறிக்கைத் தலைப்பு', 'Reported date': 'தெரிவித்த தேதி', 'Next action': 'அடுத்த நடவடிக்கை',
  'Plumbing & Water Supply': 'குழாய் மற்றும் நீர் வழங்கல்', 'Electrical': 'மின்சாரம்', 'Painting': 'வண்ணப்பூச்சு',
  'Status': 'நிலை', 'Open': 'திறந்துள்ளது', 'In Progress': 'நடைபெறுகிறது', 'Resolved': 'தீர்க்கப்பட்டது',
  'Repair cost (₹, optional)': 'பழுதுபார்ப்புச் செலவு (₹, விருப்பம்)', 'Pending': 'நிலுவையில்',
  'Photo (optional)': 'படம் (விருப்பம்)', 'Maintenance photo': 'பராமரிப்புப் படம்',
  'Save report': 'அறிக்கையைச் சேமி', 'Open report': 'அறிக்கையைத் திற', 'Record paid expense': 'செலுத்திய தொகையைப் பதிவு செய்',
  'Link existing paid expense': 'ஏற்கெனவே செலுத்திய தொகையை இணைக்கவும்',
  'No existing expense linked': 'செலவு இணைக்கப்படவில்லை',
  'Linked expense unavailable': 'இணைத்த செலவு கிடைக்கவில்லை',
  'Paid expenses recorded from this report': 'இந்த அறிக்கையிலிருந்து பதிவு செய்த செலவுகள்',
  'No maintenance reports for this property.': 'இந்த சொத்துக்குப் பராமரிப்பு அறிக்கைகள் இல்லை.',
  'Maintenance reports could not be loaded.': 'பராமரிப்பு அறிக்கைகளை ஏற்ற முடியவில்லை.',
  'The maintenance photo could not be loaded.': 'பராமரிப்புப் படத்தை ஏற்ற முடியவில்லை.',
  'This photo could not be opened.': 'இந்தப் படத்தைத் திறக்க முடியவில்லை.',
  'Enter a title, description, and next action.': 'தலைப்பு, விவரம் மற்றும் அடுத்த நடவடிக்கையை உள்ளிடவும்.',
  'The maintenance report could not be saved.': 'பராமரிப்பு அறிக்கையைச் சேமிக்க முடியவில்லை.',
  'Maintenance report saved.': 'பராமரிப்பு அறிக்கை சேமிக்கப்பட்டது.',
  'Ledgers Category': 'கணக்கேட்டுப் பிரிவு', 'Home': 'வீடு', 'Office': 'அலுவலகம்', 'Property': 'சொத்து',
  'Rental Property': 'வாடகைச் சொத்து',
  'Super Admin sign in': 'Super Admin உள்நுழைவு',
  'Use the Super Admin account created during server setup.': 'சேவையக அமைப்பின்போது உருவாக்கிய Super Admin கணக்கைப் பயன்படுத்தவும்.',
  'Customer account required.': 'வாடிக்கையாளர் கணக்கைப் பயன்படுத்தவும்.',
  'Your name': 'உங்கள் பெயர்', 'Workspace name': 'பணியிடப் பெயர்',
  'Account profile': 'கணக்கு விவரங்கள்',
  'Profile photo': 'சுயவிவரப் படம்',
  'JPG, PNG or WebP. Up to 5 MB.': 'JPG, PNG அல்லது WebP. அதிகபட்சம் 5 MB.',
  'Choose a JPG, PNG or WebP image.': 'JPG, PNG அல்லது WebP படத்தைத் தேர்ந்தெடுக்கவும்.',
  'Image must be 5 MB or smaller.': 'படத்தின் அளவு 5 MB அல்லது அதற்குக் குறைவாக இருக்க வேண்டும்.',
  'The image could not be read.': 'படத்தைப் படிக்க முடியவில்லை.',
  'Add agreement image': 'ஒப்பந்தப் படத்தைச் சேர்',
  'Replace agreement image': 'ஒப்பந்தப் படத்தை மாற்று',
  'View agreement': 'ஒப்பந்தத்தைப் பார்',
  'Agreement image (JPG, PNG or WebP, up to 5 MB)': 'ஒப்பந்தப் படம் (JPG, PNG அல்லது WebP, அதிகபட்சம் 5 MB)',
  'Old browser password (if different)': 'பழைய உலாவி கடவுச்சொல் (வேறாக இருந்தால்)',
  'Sign in to your HomeLedger account.': 'உங்கள் HomeLedger கணக்கில் உள்நுழையவும்.',
  'This account is suspended.': 'இந்தக் கணக்கு இடைநிறுத்தப்பட்டுள்ளது.',
  'Your session ended. Sign in again to continue.': 'உங்கள் அமர்வு முடிந்தது. தொடர மீண்டும் உள்நுழையவும்.',
  'Cannot verify your session. Reconnecting…': 'அமர்வைச் சரிபார்க்க முடியவில்லை. மீண்டும் இணைக்கிறது…',
  'Subcategory': 'துணைப்பிரிவு', 'Add subcategory': 'துணைப்பிரிவைச் சேர்',
  'Delete subcategories': 'துணைப்பிரிவுகளை நீக்கு',
  'No subcategories to delete.': 'நீக்குவதற்குத் துணைப்பிரிவுகள் இல்லை.',
  'The subcategory list could not be loaded.': 'துணைப்பிரிவுப் பட்டியலை ஏற்ற முடியவில்லை.',
  'Remove “{name}” from the list? Add it again to recover its records.': 'பட்டியலிலிருந்து “{name}” என்பதை நீக்கவா? அதன் பதிவுகளை மீட்டெடுக்க மீண்டும் சேர்க்கவும்.',
  'Subcategory name': 'துணைப்பிரிவின் பெயர்', 'Default account': 'இயல்புநிலைக் கணக்கு', 'Create account': 'கணக்கை உருவாக்கு',
  'Subcategory account created.': 'துணைப்பிரிவுக் கணக்கு உருவாக்கப்பட்டது.',
  'The subcategory could not be saved. Check browser storage and try again.': 'துணைப்பிரிவைச் சேமிக்க முடியவில்லை. உலாவி சேமிப்பைச் சரிபார்த்து மீண்டும் முயலவும்.',
  'Add Office Transaction': 'அலுவலகப் பதிவு சேர்', 'Add Property Transaction': 'சொத்துப் பதிவு சேர்',
  'Office Income': 'அலுவலக வரவு', 'Office Expense': 'அலுவலகச் செலவு',
  'Rental Income': 'வாடகை வரவு', 'Property Expense': 'சொத்துச் செலவு',
  'Client Payment': 'வாடிக்கையாளர் கட்டணம்', 'Project Advance': 'திட்ட முன்பணம்',
  'Consultation Fee': 'ஆலோசனைக் கட்டணம்', 'Design & Estimation Fee': 'வடிவமைப்பு மற்றும் மதிப்பீட்டுக் கட்டணம்',
  'Site Visit Fee': 'தளப் பார்வைக் கட்டணம்', 'Other Income': 'பிற வரவு',
  'Staff Salary': 'பணியாளர் சம்பளம்', 'Office Rent': 'அலுவலக வாடகை',
  'Electricity & Internet': 'மின்சாரம் மற்றும் இணையம்', 'Software Subscription': 'மென்பொருள் சந்தா',
  'Travel & Site Visits': 'பயணம் மற்றும் தளப் பார்வைகள்', 'Printing & Stationery': 'அச்சிடுதல் மற்றும் எழுதுபொருட்கள்',
  'Equipment': 'உபகரணங்கள்', 'Marketing': 'சந்தைப்படுத்தல்', 'Other Expenses': 'பிற செலவுகள்',
  'Monthly Rent': 'மாத வாடகை', 'Pending Rent Received': 'பெற்ற நிலுவை வாடகை',
  'Parking Rent': 'வாகன நிறுத்துமிட வாடகை', 'Maintenance Charges Collected': 'வசூலித்த பராமரிப்புக் கட்டணம்',
  'Repairs & Maintenance': 'பழுது மற்றும் பராமரிப்பு', 'Property Tax': 'சொத்து வரி',
  'Water & Electricity': 'தண்ணீர் மற்றும் மின்சாரம்', 'Painting & Cleaning': 'வண்ணப்பூச்சு மற்றும் சுத்தம்',
  'Association Charges': 'சங்கக் கட்டணம்', 'Brokerage': 'தரகுக் கட்டணம்', 'Insurance': 'காப்பீடு',
  "Today's spending": 'இன்றைய செலவு', "Today's expenses": 'இன்றைய செலவுகள்',
  'Total spent today': 'இன்றைய மொத்தச் செலவு', 'No expenses today': 'இன்று செலவுகள் இல்லை',
  'Add an expense to see it here.': 'செலவைச் சேர்த்தால் அது இங்கே தெரியும்.',
  'Undo': 'மீட்டெடு', 'Transaction restored.': 'பரிவர்த்தனை மீட்டெடுக்கப்பட்டது.',
  'The transaction could not be restored.': 'பரிவர்த்தனையை மீட்டெடுக்க முடியவில்லை.',
  'This month already has an income entry. Remove it before restoring the deleted income.': 'இந்த மாதத்திற்கு ஏற்கெனவே வரவு உள்ளது. நீக்கிய வரவை மீட்டெடுப்பதற்கு முன் அதை நீக்கவும்.',
  'HomeLedger | Household accounts': 'HomeLedger | வீட்டுக் கணக்குகள்',
  'Sign in': 'உள்நுழைக', 'Sign up': 'பதிவு செய்க', 'Sign out': 'வெளியேறு',
  'Signing in…': 'உள்நுழைகிறது…', 'Creating account…': 'கணக்கு உருவாக்கப்படுகிறது…',
  'Email': 'மின்னஞ்சல்', 'Password': 'கடவுச்சொல்', 'Account action': 'கணக்கு செயல்',
  'Accounts and ledger data are stored in this browser.': 'கணக்குகளும் பதிவுகளும் இந்த உலாவியில் சேமிக்கப்படும்.',
  'Open HomeLedger on HTTPS or localhost to use accounts.': 'கணக்குகளைப் பயன்படுத்த HomeLedger ஐ HTTPS அல்லது localhost வழியாகத் திறக்கவும்.',
  'Use at least 8 characters for your password.': 'கடவுச்சொல்லில் குறைந்தது 8 எழுத்துகள் இருக்க வேண்டும்.',
  'An account already exists for this email. Sign in to continue.': 'இந்த மின்னஞ்சலுக்கு ஏற்கெனவே கணக்கு உள்ளது. தொடர உள்நுழையவும்.',
  'Email or password is incorrect.': 'மின்னஞ்சல் அல்லது கடவுச்சொல் தவறானது.',
  'Could not access your account. Check that browser storage is available and try again.': 'கணக்கை அணுக முடியவில்லை. உலாவி சேமிப்பைச் சரிபார்த்து மீண்டும் முயலவும்.',
  'Overview': 'கண்ணோட்டம்', 'Transactions': 'பரிவர்த்தனைகள்', 'Monthly reports': 'மாதாந்திர அறிக்கைகள்',
  'Track your household income and expenses.': 'வீட்டு வரவு செலவுகளைக் கண்காணிக்கவும்.',
  'Record and manage your daily household entries.': 'தினசரி வீட்டுக் கணக்குகளைப் பதிவு செய்து நிர்வகிக்கவும்.',
  'Review your monthly balance, cash flow and expenses.': 'மாத இருப்பு, பணப்புழக்கம் மற்றும் செலவுகளைப் பாருங்கள்.',
  'Report month': 'அறிக்கை மாதம்', 'Monthly totals': 'மாத மொத்தங்கள்', 'Main navigation': 'முதன்மை வழிசெலுத்தல்',
  'Cash flow': 'பணப்புழக்கம்', 'Income and expenses by date': 'தேதிவாரியான வரவு செலவு',
  'Income': 'வரவு', 'Expense': 'செலவு', 'Expenses': 'செலவுகள்', 'All types': 'அனைத்து வகைகள்',
  'Net balance': 'நிகர இருப்பு', 'Total income': 'மொத்த வரவு', 'Total expenses': 'மொத்த செலவு',
  'Income less expenses': 'வரவிலிருந்து செலவைக் கழித்த தொகை', 'entry': 'பதிவு', 'entries': 'பதிவுகள்',
  'Spending by category': 'வகைவாரியான செலவு', 'No expenses this month': 'இந்த மாதம் செலவுகள் இல்லை',
  'No activity to plot': 'வரைபடத்திற்குப் பதிவுகள் இல்லை',
  'Daily income and expense chart. Exact amounts are listed in the transactions table.': 'தினசரி வரவு செலவு வரைபடம். சரியான தொகைகள் பரிவர்த்தனை அட்டவணையில் உள்ளன.',
  'Day': 'நாள்', 'Most spent on': 'அதிகம் செலவான வகை', 'of expenses': 'மொத்த செலவில்', 'each': 'ஒவ்வொன்றும்',
  'Recent transactions': 'சமீபத்திய பரிவர்த்தனைகள்', 'All transactions': 'அனைத்து பரிவர்த்தனைகள்',
  'Monthly transaction details': 'மாதப் பரிவர்த்தனை விவரங்கள்', 'View all': 'அனைத்தையும் காண்க',
  'Search entries': 'பதிவுகளைத் தேடுக', 'Search transactions': 'பரிவர்த்தனைகளைத் தேடுக',
  'Transaction type': 'பரிவர்த்தனை வகை', 'Transaction types': 'பரிவர்த்தனை வகைகள்',
  'Transaction categories': 'பரிவர்த்தனைப் பிரிவுகள்', 'Download monthly report': 'மாத அறிக்கையைப் பதிவிறக்குக',
  'Download PDF': 'PDF பதிவிறக்கம்', 'Download CSV': 'CSV பதிவிறக்கம்', 'Download Excel': 'Excel பதிவிறக்கம்',
  'No matching transactions': 'பொருந்தும் பரிவர்த்தனைகள் இல்லை', 'No transactions this month': 'இந்த மாதம் பரிவர்த்தனைகள் இல்லை',
  'Try a different search or transaction type.': 'வேறு தேடல் சொல் அல்லது பரிவர்த்தனை வகையை முயலவும்.',
  'Add an income or expense to start your household ledger.': 'வீட்டுக் கணக்கைத் தொடங்க ஒரு வரவு அல்லது செலவைச் சேர்க்கவும்.',
  'Add a transaction': 'பரிவர்த்தனையைச் சேர்க்கவும்', 'Add transaction': 'பரிவர்த்தனையைச் சேர்',
  'Edit transaction': 'பரிவர்த்தனையைத் திருத்து', 'Delete transaction': 'பரிவர்த்தனையை நீக்கு',
  'Description': 'விவரம்', 'Date': 'தேதி', 'Time': 'நேரம்', 'Amount': 'தொகை', 'Amount (₹)': 'தொகை (₹)',
  'Actions': 'செயல்கள்', 'Quantity': 'அளவு', 'Unit': 'அலகு', 'kg': 'கிலோ', 'ltr': 'லிட்டர்',
  'Weight': 'எடை', 'Volume': 'கொள்ளளவு', 'Count and packaging': 'எண்ணிக்கை மற்றும் பொதி',
  'Piece (pc)': 'துண்டு (pc)', 'Pair': 'ஜோடி', 'Dozen': 'டஜன்',
  'Pack': 'பொதி', 'Packet': 'பொட்டலம்', 'Box': 'பெட்டி',
  'Bottle': 'பாட்டில்', 'Can': 'டின்', 'Jar': 'ஜாடி', 'Bag': 'பை', 'Bunch': 'கொத்து',
  'Category': 'பிரிவு', 'Type': 'வகை', 'Add': 'சேர்', 'Close': 'மூடு', 'Cancel': 'ரத்து செய்',
  'Name': 'பெயர்', 'Count as': 'கணக்கிடும் வகை', 'Add section': 'வகையைச் சேர்', 'Add transaction section': 'பரிவர்த்தனை வகையைச் சேர்',
  'Add category': 'பிரிவைச் சேர்', 'Save option': 'விருப்பத்தைச் சேமி', 'Save section': 'வகையைச் சேமி', 'Save category': 'பிரிவைச் சேமி',
  'Saved custom options': 'சேமித்த தனிப்பயன் விருப்பங்கள்', 'Save transaction': 'பரிவர்த்தனையைச் சேமி',
  'e.g. Weekly groceries': 'எ.கா. வார மளிகைப் பொருட்கள்',
  'Groceries': 'மளிகை', 'Housing': 'வீட்டு வசதி', 'Utilities': 'அடிப்படைச் சேவைகள்', 'Transport': 'போக்குவரத்து',
  'Health': 'மருத்துவம்', 'Education': 'கல்வி', 'Dining': 'உணவகச் செலவு', 'Shopping': 'பொருட்கள் வாங்குதல்', 'Other': 'பிற',
  'Rent': 'வாடகை', 'Electricity bill': 'மின் கட்டணம்', 'EMI': 'மாதத் தவணை (EMI)',
  'Salary': 'சம்பளம்', 'Business': 'வணிகம்', 'Rent received': 'பெற்ற வாடகை', 'Interest': 'வட்டி', 'Gifts': 'பரிசுகள்',
  'Delete {name}?': '{name} பதிவை நீக்கவா?', 'Delete {name}': '{name} என்பதை நீக்கு',
  'Delete “{name}” from the list? Existing transactions will keep it.': '“{name}” என்பதைப் பட்டியலில் இருந்து நீக்கவா? ஏற்கெனவே உள்ள பரிவர்த்தனைகளில் அது இருக்கும்.',
  'This name is already in use.': 'இந்தப் பெயர் ஏற்கெனவே பயன்பாட்டில் உள்ளது.', 'Enter a name.': 'பெயரை உள்ளிடவும்.',
  'This option could not be deleted. Browser storage may be unavailable.': 'இந்த விருப்பத்தை நீக்க முடியவில்லை. உலாவி சேமிப்பைச் சரிபார்க்கவும்.',
  'This option could not be saved. Browser storage may be unavailable.': 'இந்த விருப்பத்தைச் சேமிக்க முடியவில்லை. உலாவி சேமிப்பைச் சரிபார்க்கவும்.',
  'Saved transactions could not be loaded from this browser.': 'இந்த உலாவியிலிருந்து சேமித்த பரிவர்த்தனைகளை ஏற்ற முடியவில்லை.',
  'Transaction deleted.': 'பரிவர்த்தனை நீக்கப்பட்டது.', 'Transaction updated.': 'பரிவர்த்தனை புதுப்பிக்கப்பட்டது.', 'Transaction added.': 'பரிவர்த்தனை சேர்க்கப்பட்டது.',
  'The transaction could not be deleted. Browser storage may be unavailable.': 'பரிவர்த்தனையை நீக்க முடியவில்லை. உலாவி சேமிப்பைச் சரிபார்க்கவும்.',
  'The transaction could not be saved. Browser storage may be unavailable.': 'பரிவர்த்தனையைச் சேமிக்க முடியவில்லை. உலாவி சேமிப்பைச் சரிபார்க்கவும்.',
  'This transaction was deleted in another tab.': 'இந்தப் பரிவர்த்தனை வேறு உலாவித் தாவலில் நீக்கப்பட்டது.',
  'An income entry already exists for this month. Edit that entry to update your monthly income.': 'இந்த மாதத்திற்கு ஏற்கெனவே வரவுப் பதிவு உள்ளது. மாத வரவை மாற்ற அந்தப் பதிவைத் திருத்தவும்.',
  'The report could not be downloaded. Please try again.': 'அறிக்கையைப் பதிவிறக்க முடியவில்லை. மீண்டும் முயலவும்.',
  'Attach receipt images or PDFs': 'ரசீது படங்கள் அல்லது PDF கோப்புகளை இணைக்கவும்',
  'Receipt PDF': 'ரசீது PDF',
  'New files will be added to the saved receipt PDF.': 'புதிய கோப்புகள் சேமித்த ரசீது PDF உடன் சேர்க்கப்படும்.',
  'PDF selected. Enter the amount and date to save the transaction.': 'PDF தேர்ந்தெடுக்கப்பட்டது. பரிவர்த்தனையைச் சேமிக்க தொகையையும் தேதியையும் உள்ளிடவும்.',
  'Reading receipt…': 'ரசீது படிக்கப்படுகிறது…',
  'Review the scanned details and enter anything missing.': 'ஸ்கேன் செய்த விவரங்களைச் சரிபார்த்து விடுபட்டவற்றை நிரப்பவும்.',
  'Enter the amount and date manually. The receipt will be saved as a PDF.': 'தொகையையும் தேதியையும் நீங்களே உள்ளிடவும். ரசீது PDF ஆகச் சேமிக்கப்படும்.',
  'This image could not be opened. Try a JPG, PNG, or PDF.': 'இந்தப் படத்தைத் திறக்க முடியவில்லை. JPG, PNG அல்லது PDF கோப்பை முயலவும்.',
  'The receipt PDF could not be downloaded.': 'ரசீது PDF ஐ பதிவிறக்க முடியவில்லை.',
  'The receipt changed in another tab. Reopen the transaction and try again.': 'வேறு தாவலில் ரசீது மாற்றப்பட்டது. பரிவர்த்தனையை மீண்டும் திறந்து முயலவும்.',
  'A receipt file could not be opened. Choose a readable image or an unlocked PDF.': 'ஒரு ரசீது கோப்பைத் திறக்க முடியவில்லை. திறக்கக்கூடிய படம் அல்லது கடவுச்சொல் தேவையில்லாத PDF ஐத் தேர்ந்தெடுக்கவும்.',
  'Amount (INR)': 'தொகை (INR)', 'Expense category': 'செலவுப் பிரிவு', 'Summary': 'சுருக்கம்',
  'HomeLedger monthly report': 'HomeLedger மாத அறிக்கை', 'Monthly report': 'மாத அறிக்கை',
  'Indian rupees (INR)': 'இந்திய ரூபாய் (INR)', 'Page': 'பக்கம்',
}));

const languageKey = 'homeledger-language';
let ledgerLanguage = 'en';
try {
  if (localStorage.getItem(languageKey) === 'ta') ledgerLanguage = 'ta';
} catch {
  // Language selection still works for the current page.
}

function t(text, values = {}) {
  const translated = ledgerLanguage === 'ta' ? tamil.get(text) ?? text : text;
  return translated.replace(/\{(\w+)\}/g, (token, name) => values[name] ?? token);
}

const staticLabels = [];
const textNodes = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
while (textNodes.nextNode()) {
  const node = textNodes.currentNode;
  const text = node.data.trim();
  if (tamil.has(text) && !node.parentElement.closest('[translate="no"]')) {
    staticLabels.push(() => { node.data = ' ' + t(text) + ' '; });
  }
}
for (const element of document.querySelectorAll('[aria-label], [placeholder], optgroup[label], img[alt]')) {
  for (const attribute of ['aria-label', 'placeholder', 'label', 'alt']) {
    const text = element.getAttribute(attribute);
    if (tamil.has(text)) staticLabels.push(() => element.setAttribute(attribute, t(text)));
  }
}

function applyLanguage() {
  document.documentElement.lang = ledgerLanguage;
  document.title = t('HomeLedger | Household accounts');
  staticLabels.forEach(update => update());
  for (const button of document.querySelectorAll('[data-language]')) {
    button.textContent = ledgerLanguage === 'ta' ? 'English' : 'தமிழ்';
    button.lang = ledgerLanguage === 'ta' ? 'en' : 'ta';
  }
}

applyLanguage();
for (const button of document.querySelectorAll('[data-language]')) {
  button.addEventListener('click', () => {
    ledgerLanguage = ledgerLanguage === 'ta' ? 'en' : 'ta';
    try {
      localStorage.setItem(languageKey, ledgerLanguage);
    } catch {
      // Keep the current selection when storage is unavailable.
    }
    applyLanguage();
    document.dispatchEvent(new Event('ledgerlanguagechange'));
  });
}
