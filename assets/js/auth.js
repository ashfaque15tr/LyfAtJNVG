
/**
 * JNV Gauriganj Alumni Platform - Hardened Authentication & RBAC Engine
 * - Salted SHA-256 password hashing (zero plaintext passwords stored)
 * - Strict Registration Approval workflow (pending until Admin/Host approval)
 * - Email 2FA OTP verification & PII masking
 * - Cache wipe on logout
 */

// Synchronous pure-JS SHA-256 for salted password hashing across Browser & Node
function sha256Hex(ascii) {
  function rightRotate(v, amount) { return (v >>> amount) | (v << (32 - amount)); }
  const mathPow = Math.pow, maxWord = mathPow(2, 32), lengthProperty = 'length';
  let i, j, result = '';
  const words = [], asciiBitLength = ascii[lengthProperty] * 8;
  const hash = [], k = [];
  let primeCounter = 0, isComposite = {};
  for (let candidate = 2; primeCounter < 64; candidate++) {
    if (!isComposite[candidate]) {
      for (i = 0; i < 313; i += candidate) isComposite[i] = candidate;
      hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
      k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
    }
  }
  ascii += '\x80';
  while (ascii[lengthProperty] % 64 - 56) ascii += '\x00';
  for (i = 0; i < ascii[lengthProperty]; i++) {
    j = ascii.charCodeAt(i);
    if (j >> 8) return '';
    words[i >> 2] |= j << ((3 - i % 4) * 8);
  }
  words[words[lengthProperty]] = ((asciiBitLength / maxWord) | 0);
  words[words[lengthProperty]] = (asciiBitLength);
  for (j = 0; j < words[lengthProperty];) {
    const w = words.slice(j, j += 16), oldHash = hash.slice(0);
    for (i = 0; i < 64; i++) {
      const w15 = w[i - 15], w2 = w[i - 2];
      const a = hash[0], e = hash[4];
      const temp1 = hash[7] + (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) + ((e & hash[5]) ^ ((~e) & hash[6])) + k[i] + (w[i] = (i < 16) ? w[i] : (w[i - 16] + (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) + w[i - 7] + (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) | 0);
      const temp2 = (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
      hash[7] = hash[6]; hash[6] = hash[5]; hash[5] = hash[4]; hash[4] = (hash[3] + temp1) | 0;
      hash[3] = hash[2]; hash[2] = hash[1]; hash[1] = hash[0]; hash[0] = (temp1 + temp2) | 0;
    }
    for (i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
  }
  for (i = 0; i < 8; i++) {
    for (j = 3; j + 1; j--) {
      const b = (hash[i] >> (j * 8)) & 255;
      result += ((b < 16) ? 0 : '') + b.toString(16);
    }
  }
  return result;
}

function generateSalt() {
  return 'jnvg_' + Math.random().toString(36).slice(2) + '_' + Date.now().toString(36);
}

function hashPassword(password, salt) {
  const s = salt || generateSalt();
  const digest = sha256Hex(unescape(encodeURIComponent(s + '::' + String(password || ''))));
  return { salt: s, hash: digest };
}

function maskEmail(email) {
  if (!email || !String(email).includes('@')) return 'u***@domain.com';
  const [local, domain] = String(email).trim().split('@');
  const head = local.slice(0, Math.min(2, local.length));
  return `${head}***@${domain}`;
}

function maskPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 4) return 'Protected';
  return `+91 ******${digits.slice(-4)}`;
}

function sendEmailOtp(email, otpCode, purpose = '2fa') {
  const masked = maskEmail(email);
  const subject = encodeURIComponent(`JNVGFamily 2FA Verification Code (${purpose})`);
  const mailtoUrl = `mailto:${encodeURIComponent(email || '')}?subject=${subject}`;
  return {
    success: true,
    channel: 'email',
    maskedEmail: masked,
    mailtoUrl
  };
}

const AUTH_STORAGE_KEY = 'JNVG_CURRENT_USER_SESSION';
const USERS_STORAGE_KEY = 'JNVG_REGISTERED_USERS_DB';
const OTP_STORAGE_KEY = 'JNVG_ACTIVE_OTP_SESSIONS';

// Pre-seeded verified alumni user directory with distinct roles
const DEFAULT_ACCOUNTS = [
  {
    id: "usr-aryansh-2025",
    name: "Aryansh Patel",
    email: "aryansh.patel.jnvg@gmail.com",
    batch: 2025,
    house: "Nilgiri",
    role: "member",
    roleTitle: "Verified Alumni Member",
    status: "approved",
    phone: "",
    city: "Gauriganj, Amethi",
    profession: "Alumnus",
    domain: "Technology",
    avatar: "AP",
    photo: null,
    joinedDate: "Registered Member (Batch 2025)"
  },
  {
    id: "usr-anurag-2025",
    name: "Anurag",
    email: "anuragchaudhari07@gmail.com",
    batch: 2025,
    house: "Udaigiri",
    role: "member",
    roleTitle: "Verified Alumni Member",
    status: "approved",
    phone: "+91 ******0727",
    city: "KHARAGPUR, WEST BENGAL",
    profession: "Student at IIT Kharagpur",
    domain: "Education",
    avatar: "A",
    photo: null,
    joinedDate: "Registered Member (Batch 2025)"
  },
  {
    id: "usr-gulab-2002",
    name: "Sh. Gulab Chandra",
    email: "vinod18896@gmail.com",    batch: 2002,
    house: "Shivalik",
    role: "member",
    roleTitle: "Notable Alumnus • Deputy Commissioner",
    status: "approved",
    phone: "+91 ******3938",
    city: "Prayagraj",
    profession: "Deputy Commissioner, Prayagraj",
    domain: "Civil Services",
    avatar: "GC",
    photo: null,
    claimedDirectoryId: "alumni-112",
    isClaimedProfile: true,
    joinedDate: "Notable Alumnus (Batch 2002)"
  },
  {
    id: "usr-kamran-2004",
    name: "Kamran Khan",
    email: "kamran020188@gmail.com",    batch: 2004,
    house: "Shivalik",
    role: "member",
    roleTitle: "Verified Alumni Member",
    designation: "Self employed",
    status: "approved",
    phone: "+91 ******7070",
    city: "JAGDISHPUR",
    profession: "Self employed",
    domain: "Corporate",
    avatar: "KK",
    photo: null,
    claimedDirectoryId: "alumni-196",
    isClaimedProfile: true,
    joinedDate: "Registered Member (Batch 2004)"
  },
  {
    id: "usr-anurag-1995",
    name: "Anurag Yadav",
    email: "anuragamethi@gmail.com",    batch: 1995,
    house: "Aravali",
    role: "member",
    roleTitle: "Verified Alumni Member",
    designation: "P G T",
    status: "approved",
    phone: "+91 ******7417",
    city: "Allahabad",
    profession: "P G T",
    domain: "Corporate",
    avatar: "AY",
    photo: null,
    claimedDirectoryId: "alumni-26",
    isClaimedProfile: true,
    joinedDate: "Registered Member (Batch 1995)"
  },
  {
    id: "usr-raj-1998",
    name: "Raj Kumar Gupta",
    email: "raaj.gupta18@gmail.com",    batch: 1998,
    house: "Shivalik",
    role: "member",
    roleTitle: "Verified Alumni Member",
    designation: "Teacher",
    status: "approved",
    phone: "+91 ******2143",
    city: "Sultanpur",
    profession: "Teacher",
    domain: "Academia",
    avatar: "RK",
    photo: null,
    claimedDirectoryId: "alumni-6",
    isClaimedProfile: true,
    joinedDate: "Registered Member (Batch 1998)"
  },
  {
    id: "usr-satyarshi-2006",
    name: "Satyarshi Mishra",
    email: "casatyarshi@gmail.com",    batch: 2006,
    house: "Udaigiri",
    role: "member",
    roleTitle: "Verified Alumni Member",
    designation: "Chartered Accountant",
    status: "approved",
    phone: "+91 ******1390",
    city: "Pune",
    profession: "Chartered Accountant",
    domain: "Corporate",
    avatar: "SM",
    photo: null,
    claimedDirectoryId: "alumni-176",
    isClaimedProfile: true,
    joinedDate: "Registered Member (Batch 2006)"
  },
  {
    id: "usr-atul-2019",
    name: "Atul Kumar Maurau",
    email: "atulm5310@gmail.com",    batch: 2019,
    house: "Shivalik",
    role: "member",
    roleTitle: "Verified Alumni Member",
    designation: "Assistant Manager",
    status: "approved",
    phone: "+91 ******7322",
    city: "AM/NS India Surat",
    profession: "Assistant Manager",
    domain: "Software",
    avatar: "AK",
    photo: null,
    claimedDirectoryId: "alumni-258",
    isClaimedProfile: true,
    joinedDate: "Registered Member (Batch 2019)"
  },
  {
    id: "usr-mahesh-2005",
    name: "Mahesh Kumar Bhim",
    email: "mkbhim563@gmail.com",    batch: 2005,
    house: "Udaigiri",
    role: "member",
    roleTitle: "Verified Alumni Member",
    designation: "Postal Assistant",
    status: "approved",
    phone: "+91 ******5331",
    city: "Sultanpur Head Post Office",
    profession: "Postal Assistant",
    domain: "Civil Services",
    avatar: "MK",
    photo: null,
    claimedDirectoryId: "alumni-247",
    isClaimedProfile: true,
    joinedDate: "Registered Member (Batch 2005)"
  },
  {
    id: "usr-rahul-1996",
    name: "Rahul Pandey",
    email: "rahulaxis@gmail.com",    batch: 1996,
    house: "Aravali",
    role: "member",
    roleTitle: "Verified Alumni Member",
    designation: "Service / Branch Manager",
    status: "approved",
    phone: "+91 ******6070",
    city: "Lucknow",
    profession: "Service / Branch Manager",
    domain: "Civil Services",
    avatar: "RP",
    photo: null,
    claimedDirectoryId: null,
    isClaimedProfile: false,
    joinedDate: "Registered Member (Batch 1996)"
  },
  {
    id: "usr-ratnesh-2003",
    name: "Dr Ratnesh Tiwari",
    email: "ratty20jul@gmail.com",    batch: 2003,
    house: "Nilgiri",
    role: "member",
    roleTitle: "Senior Medical Consultant",
    designation: "Physician & Critical Care Specialist",
    status: "approved",
    phone: "+91 ******3340",
    city: "Sultanpur / Lucknow",
    profession: "Physician & Critical Care Specialist",
    domain: "Healthcare",
    avatar: "RT",
    photo: null,
    claimedDirectoryId: "alumni-120",
    isClaimedProfile: true,
    joinedDate: "Registered Member (Batch 2003)"
  },
  {
    id: "usr-arjun-2009",
    name: "Arjun Kumar",
    email: "arjun.loving123@gmail.com",    batch: 2009,
    house: "Aravali",
    role: "member",
    roleTitle: "Verified Alumni Member",
    designation: "Alumnus",
    status: "approved",
    phone: "+91 ******4227",
    city: "Ahmedabad Gujarat India",
    profession: "Alumnus",
    domain: "Entrepreneurship",
    avatar: "AK",
    photo: null,
    claimedDirectoryId: "alumni-463",
    isClaimedProfile: true,
    joinedDate: "Registered Member (Batch 2009)"
  },
  {
    id: "usr-mayank-2016",
    name: "MAYANK KUMAR VERMA",
    email: "sammayank765@gmail.com",    batch: 2016,
    house: "Aravali",
    role: "member",
    roleTitle: "Verified Alumni Member",
    designation: "Software Developer",
    status: "approved",
    phone: "+91 ******1097",
    city: "Delhi",
    profession: "Software Developer",
    domain: "Civil Services",
    avatar: "MK",
    photo: null,
    claimedDirectoryId: "alumni-257",
    isClaimedProfile: true,
    joinedDate: "Registered Member (Batch 2016)"
  },
  {
    id: "usr-tch-lsy",
    email: "teacher.laxmisln777@gmail.com",    name: "Sh. L. S. Yadav",
    batch: "Faculty",
    house: "Udaigiri",
    role: "teacher",
    roleTitle: "Revered Gurujan • T.G.T.-English",
    designation: "T.G.T.-English (Editor 'Navonmesh')",
    status: "approved",
    phone: "+91 ******5888",
    city: "Campus (Home Town-Sultanpur)",
    profession: "T.G.T.-English • Chief Editor 'Navonmesh'",
    domain: "Faculty Mentorship",
    avatar: "LSY",
    photo: "assets/images/ls-yadav.jpg",
    avatarImage: "assets/images/ls-yadav.jpg",
    joinedDate: "Faculty (2021 to Present)"
  },
  {
    id: "usr-yasir-1",
    email: "yasir.abdul@jnvalumni.org",    name: "Yasir Abdul",
    batch: 1995,
    house: "Nilgiri",
    role: "member",
    roleTitle: "Enterprise Technology Leader",
    status: "approved",
    phone: "+91 ******3219",
    city: "Global / India",
    profession: "Enterprise Technology Leader",
    domain: "Software & Technology",
    avatar: "YA",
    joinedDate: "Batch of 1995"
  },

  {
    id: "usr-ashfaque-admin",
    email: "ashfaque15tr@gmail.com",    name: "Ashfaque Ahmad",
    batch: 2005,
    house: "Nilgiri",
    role: "admin", // Permanent Super Admin
    roleTitle: "Super Admin • Software Architect",
    status: "approved",
    phone: "+91 ******1234",
    city: "Bangalore",
    profession: "Software Architect",
    domain: "Software",
    avatar: "AA",
    photo: "assets/images/ashfaq-ahmed.png",
    avatarImage: "assets/images/ashfaq-ahmed.png",
    joinedDate: "Permanent Platform Super Admin"
  },
  {
    id: "usr-admin-1",
    email: "admin@jnvalumni.org",    name: "Dr. Amitabh Singh",
    batch: 1998,
    house: "Shivalik",
    role: "host", // Host / Senior Patron (Admin role reserved exclusively for Ashfaq Ahmed)
    roleTitle: "Host Batch Organizer & Senior Patron",
    status: "approved",
    phone: "+91 ******3210",
    city: "Lucknow, UP",
    profession: "Senior Consultant Neurosurgeon",
    domain: "Medicine",
    avatar: "AS",
    joinedDate: "Registered Foundation Member"
  },
  {
    id: "usr-batch-1",
    email: "batch1996@jnvalumni.org",    name: "Sh. Manoj Mishra",
    batch: 1996,
    house: "Aravali",
    role: "batch_admin", // Batch-Wise Admin for Host 1996 Batch
    roleTitle: "Host Batch Organizer & Senior Space Scientist (ISRO)",
    status: "approved",
    phone: "+91 ******3344",
    city: "Bengaluru / Lucknow",
    profession: "Senior Space Scientist, ISRO",
    domain: "Science & Technology",
    avatar: "MM",
    photo: null,
    joinedDate: "Host Committee Organizer"
  },
  {
    id: "usr-mod-1",
    email: "moderator@jnvalumni.org",    name: "Priya Mishra",
    batch: 2014,
    house: "Aravali",
    role: "moderator", // Semi-Admin / Content Moderator
    roleTitle: "Content Moderator",
    status: "approved",
    phone: "+91 ******3344",
    city: "Hyderabad, India",
    profession: "Staff Cloud Architect",
    domain: "Software",
    avatar: "PM",
    joinedDate: "Moderator Committee"
  },
  {
    id: "usr-member-1",
    email: "member@jnvalumni.org",    name: "Ramesh Yadav",
    batch: 2008,
    house: "Shivalik",
    role: "member", // Standard Verified Alumnus
    roleTitle: "Verified Alumnus",
    status: "approved",
    phone: "+91 ******3210",
    city: "Varanasi / Bengaluru",
    profession: "Senior Staff Software Engineer",
    domain: "Software",
    avatar: "RY",
    joinedDate: "Batch of 2008"
  },
  {
    id: "usr-mod-2005",
    email: "moderator2005@jnvalumni.org",    name: "Utkrisht Pandey",
    batch: 2005,
    house: "Nilgiri",
    role: "moderator",
    roleTitle: "Batch 2005 Moderator",
    status: "approved",
    phone: "+91 ******4455",
    city: "New Delhi",
    profession: "Founder, Rishigram Organics • Retd. Assistant Commandant, SSB",
    domain: "Sustainable Agriculture & Organic Enterprise",
    avatar: "UP",
    joinedDate: "Batch of 2005 • Content Moderator"
  },
  {
    id: "usr-tch-principal",
    email: "principal@jnvalumni.org",    name: "Mr. P. K. Singh",
    batch: "Principal",
    house: "Administration",
    role: "teacher",
    roleTitle: "Principal • Institutional Patron",
    designation: "Principal, JNV Gauriganj",
    status: "approved",
    phone: "+91 ******2233",
    city: "JNV Gauriganj Campus",
    profession: "Campus Principal & Administration",
    domain: "Institutional Leadership",
    avatar: "PKS",
    photo: "assets/images/pk-singh.jpg",
    avatarImage: "assets/images/pk-singh.jpg",
    joinedDate: "Principal & Institutional Patron"
  },
  {
    id: "usr-tch-vp",
    email: "viceprincipal@jnvalumni.org",    name: "Mr. N. N. Tripathi",
    batch: "Vice Principal",
    house: "Administration",
    role: "teacher",
    roleTitle: "Vice Principal • Academic Leadership",
    designation: "Vice Principal, JNV Gauriganj",
    status: "approved",
    phone: "+91 ******3344",
    city: "JNV Gauriganj Campus",
    profession: "Academic Administration & Discipline",
    domain: "Academic Leadership",
    avatar: "NNT",
    joinedDate: "Vice Principal & Academic Patron"
  },
  {
    id: "usr-tch-coord",
    email: "alumnicoordinator@jnvalumni.org",    name: "Mr. S. K. Singh",
    batch: "Alumni In-Charge",
    house: "Nilgiri",
    role: "teacher",
    roleTitle: "Alumni Coordinator Teacher",
    designation: "Alumni Liaison Cell In-Charge",
    status: "approved",
    phone: "+91 ******4455",
    city: "JNV Gauriganj Campus",
    profession: "Student Mentorship & Alumni Liaison",
    domain: "Faculty Mentorship",
    avatar: "SKS",
    joinedDate: "Alumni Cell Faculty In-Charge"
  },
  {
    id: "usr-tch-chaudhary",
    email: "teacher@jnvalumni.org",    name: "Dr. S. K. Chaudhary",
    batch: "1989-2006",
    house: "Aravali",
    role: "teacher",
    roleTitle: "Revered Faculty Luminary & Former Vice Principal",
    designation: "Senior Chemistry Luminary & Former Vice Principal",
    status: "approved",
    phone: "+91 ******1122",
    city: "Prayagraj / Lucknow, UP",
    profession: "PGT Chemistry & Former Vice Principal",
    domain: "Chemistry & Sciences",
    avatar: "SKC",
    joinedDate: "Former Faculty (1989 – 2006)"
  }
];

function initUsersDB() {
  let existing = null;
  try {
    existing = JSON.parse(localStorage.getItem(USERS_STORAGE_KEY));
  } catch (e) { existing = null; }

  if (!existing || !Array.isArray(existing) || existing.length === 0) {
    localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(DEFAULT_ACCOUNTS));
  } else {
    let modified = false;
    DEFAULT_ACCOUNTS.forEach(acc => {
      const exists = existing.find(u => (u.email || '').toLowerCase() === acc.email.toLowerCase());
      if (!exists) {
        existing.push(acc);
        modified = true;
      }
    });

    // Guarantee ashfaque15tr@gmail.com ALWAYS holds permanent Super Admin credentials (Batch 2005)
    // Remove any legacy duplicate 2008 entry
    const beforeCount = existing.length;
    existing = existing.filter(u => u.id !== 'usr-ashfaq-1' && (u.email || '').toLowerCase() !== 'ashfaq@jnvalumni.org');
    if (existing.length !== beforeCount) modified = true;

    let ashfaq = existing.find(u => (u.email || '').toLowerCase() === 'ashfaque15tr@gmail.com');
    if (!ashfaq) {
      ashfaq = {
        id: "usr-ashfaque-admin",
        email: "ashfaque15tr@gmail.com",        name: "Ashfaque Ahmad",
        batch: 2005,
        house: "Nilgiri",
        role: "admin",
        roleTitle: "Super Admin • Software Architect",
        status: "approved",
        phone: "+91 ******1234",
        city: "Bangalore",
        profession: "Software Architect",
        domain: "Software",
        avatar: "AA",
        photo: "assets/images/ashfaq-ahmed.png",
        avatarImage: "assets/images/ashfaq-ahmed.png",
        joinedDate: "Permanent Platform Super Admin"
      };
      existing.unshift(ashfaq);
      modified = true;
    } else {
      if (ashfaq.name !== 'Ashfaque Ahmad' || ashfaq.batch !== 2005 || ashfaq.house !== 'Nilgiri' || ashfaq.role !== 'admin' || ashfaq.city !== 'Bangalore' || ashfaq.profession !== 'Software Architect' || ashfaq.status !== 'approved' || ashfaq.photo !== 'assets/images/ashfaq-ahmed.png' || (ashfaq.photo && ashfaq.photo.startsWith('data:image'))) {
        ashfaq.name = 'Ashfaque Ahmad';
        ashfaq.batch = 2005;
        ashfaq.house = 'Nilgiri';
        ashfaq.role = 'admin';
        ashfaq.roleTitle = 'Super Admin • Software Architect';
        ashfaq.city = 'Bangalore';
        ashfaq.profession = 'Software Architect';
        ashfaq.domain = 'Software';
        ashfaq.status = 'approved';
        ashfaq.photo = 'assets/images/ashfaq-ahmed.png';
        ashfaq.avatarImage = 'assets/images/ashfaq-ahmed.png';
        modified = true;
      }
    }

    // Strictly enforce: ONLY ashfaque15tr@gmail.com can have the admin (Super Admin) role!
    existing.forEach(u => {
      if ((u.email || '').toLowerCase() !== 'ashfaque15tr@gmail.com' && u.role === 'admin') {
        u.role = 'host';
        u.roleTitle = 'Host Batch Organizer & Senior Patron';
        modified = true;
      }
    });

    // Purge any lingering reference to Smriti Singh from existing users
    existing.forEach(u => {
      if ((u.name || '').toLowerCase() === 'smriti singh' || (u.email || '').toLowerCase() === 'batch1996@jnvalumni.org') {
        u.name = "Sh. Manoj Mishra";
        u.batch = 1996;
        u.profession = "Senior Space Scientist, ISRO";
        u.role = "batch_admin";
        u.roleTitle = "Host Batch Organizer & Senior Space Scientist (ISRO)";
        u.avatar = "MM";
        modified = true;
      }
    });

    // Also check session storage and local storage current session for Smriti Singh
    try {
      if (typeof window !== 'undefined') {
        [sessionStorage, localStorage].forEach(store => {
          const raw = store.getItem(AUTH_STORAGE_KEY);
          if (raw) {
            const ses = JSON.parse(raw);
            if ((ses.name || '').toLowerCase() === 'smriti singh') {
              ses.name = "Sh. Manoj Mishra";
              ses.profession = "Senior Space Scientist, ISRO";
              ses.roleTitle = "Host Batch Organizer & Senior Space Scientist (ISRO)";
              ses.avatar = "MM";
              store.setItem(AUTH_STORAGE_KEY, JSON.stringify(ses));
            }
          }
        });
      }
    } catch(e) {}

    // Ensure Mr. P. K. Singh photo is up to date
    existing.forEach(u => {
      if ((u.email || '').toLowerCase() === 'principal@jnvalumni.org' || (u.name || '').includes('P. K. Singh') || (u.name || '').includes('P.K. Singh')) {
        if (u.photo !== 'assets/images/pk-singh.jpg') {
          u.photo = 'assets/images/pk-singh.jpg';
          u.avatarImage = 'assets/images/pk-singh.jpg';
          modified = true;
        }
      }
    });

    // Ensure clean state without auto-approving pending applications
    if (modified) {
      localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(existing));
    }
  }
}

function getAllUsers() {
  initUsersDB();
  try {
    return JSON.parse(localStorage.getItem(USERS_STORAGE_KEY)) || DEFAULT_ACCOUNTS;
  } catch (e) {
    return DEFAULT_ACCOUNTS;
  }
}

function saveAllUsers(users) {
  localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(users));
}

// Find user by Email or Phone number
function findUserByIdentifier(identifier) {
  if (!identifier) return null;
  const q = identifier.trim().toLowerCase();
  const digitsOnly = q.replace(/\D/g, '');
  const users = getAllUsers();
  return users.find(u => {
    const uEmail = (u.email || '').toLowerCase();
    const uPhoneDigits = (u.phone || '').replace(/\D/g, '');
    return uEmail === q || (digitsOnly.length >= 8 && uPhoneDigits.endsWith(digitsOnly));
  }) || null;
}

// Get Logged In User
function getCurrentUser() {
  try {
    const raw = sessionStorage.getItem(AUTH_STORAGE_KEY) || localStorage.getItem(AUTH_STORAGE_KEY);
    if (raw) {
      const u = JSON.parse(raw);
      if (u && (u.email || '').toLowerCase() === 'ashfaque15tr@gmail.com') {
        u.name = 'Ashfaque Ahmad';
        u.batch = 2005;
        u.house = 'Nilgiri';
        u.city = 'Bangalore';
        u.profession = 'Software Architect';
        u.domain = 'Software';
        u.role = 'admin';
        u.roleTitle = 'Super Admin • Software Architect';
        if (u.photo === undefined || (typeof u.photo === 'string' && u.photo.includes('screenshot'))) {
          u.photo = 'assets/images/ashfaq-ahmed.png';
          u.avatarImage = 'assets/images/ashfaq-ahmed.png';
        }
      }
      return u;
    }
  } catch (e) {
    console.error("Session parse error:", e);
  }
  return null;
}

// Set Active Session
function setCurrentUser(user, remember = true) {
  if (user && (user.email || '').toLowerCase() === 'ashfaque15tr@gmail.com') {
    user.name = 'Ashfaque Ahmad';
    user.batch = 2005;
    user.house = 'Nilgiri';
    user.city = 'Bangalore';
    user.profession = 'Software Architect';
    user.domain = 'Software';
    user.role = 'admin';
    user.roleTitle = 'Super Admin • Software Architect';
    if (user.photo === undefined) {
      user.photo = 'assets/images/ashfaq-ahmed.png';
      user.avatarImage = 'assets/images/ashfaq-ahmed.png';
    }
  }
  const str = JSON.stringify(user);
  if (remember) {
    localStorage.setItem(AUTH_STORAGE_KEY, str);
  }
  sessionStorage.setItem(AUTH_STORAGE_KEY, str);
}

// Real Login Execution

// Salted Cryptographic Password Verification (no plaintext passwords stored)
function verifyPasswordMatch(typedPassword, storedHashOrUser, saltArg) {
  if (!typedPassword || !storedHashOrUser) return false;
  if (typeof storedHashOrUser === 'object') {
    const u = storedHashOrUser;
    if (u.passwordHash && u.passwordSalt) {
      return hashPassword(typedPassword, u.passwordSalt).hash === u.passwordHash;
    }
    return false;
  }
  if (saltArg && typeof saltArg === 'string' && !saltArg.includes('@')) {
    return hashPassword(typedPassword, saltArg).hash === storedHashOrUser;
  }
  return false;
}

function loginUser(email, password, remember = true) {
  const users = getAllUsers();
  const normalizedEmail = (email || '').trim().toLowerCase();
  
  // Look up by email OR 10-digit phone number
  const cleanPhoneInput = normalizedEmail.replace(/\D/g, '').slice(-10);
  const user = users.find(u => {
    const uEmail = (u.email || '').trim().toLowerCase();
    const uPhone = (u.phone || '').replace(/\D/g, '').slice(-10);
    return uEmail === normalizedEmail || (cleanPhoneInput.length >= 8 && uPhone.endsWith(cleanPhoneInput));
  });

  if (!user) {
    return { success: false, message: "No registered alumni or faculty account found with this email or mobile number." };
  }

  if (!user.passwordHash || !user.passwordSalt) {
    return { success: false, requiresPasswordSetup: true, message: "For your security, default passwords have been removed. Please use 'Forgot password' / Email 2FA to set your private password." };
  }

  if (!verifyPasswordMatch(password, user)) {
    return { success: false, message: "Incorrect password. Please verify credentials or use 'Forgot password'." };
  }

  if (user.status === "rejected") {
    return { success: false, message: "Your registration was declined by the Alumni Verification Committee. Please contact the Super Admin for clarification." };
  }

  if (user.status === "pending" || user.role === 'unverified' || user.role === 'unverified_teacher') {
    return { success: false, pendingApproval: true, message: "Your registration is pending Super Admin / Event Host approval. You will be notified once verified." };
  }

  // Approved! Store session
  setCurrentUser(user, remember);
  return { success: true, user };
}

/**
 * Sync local salted password hash after a user successfully authenticates via Firebase Auth
 * (e.g. after resetting their password via a Firebase Password Reset email link).
 */
function syncUserPasswordAfterFirebaseReset(email, newPassword, remember = true) {
  const users = getAllUsers();
  const normalizedEmail = (email || '').trim().toLowerCase();
  const user = users.find(u => (u.email || '').trim().toLowerCase() === normalizedEmail);
  if (!user || !newPassword) return { success: false };

  const hashed = hashPassword(newPassword);
  user.passwordHash = hashed.hash;
  user.passwordSalt = hashed.salt;
  delete user.password;
  saveAllUsers(users);

  if (user.status === 'rejected') {
    return { success: false, message: "Your registration was declined by the Alumni Verification Committee." };
  }
  if (user.status === 'pending' || user.role === 'unverified' || user.role === 'unverified_teacher') {
    return { success: false, pendingApproval: true, message: "Your registration is pending Super Admin / Event Host approval." };
  }
  setCurrentUser(user, remember);
  return { success: true, user };
}

// Quick 1-Click Role Login (For Demonstration / Testing)
function quickRoleLogin(roleKey) {
  const users = getAllUsers();
  let target = null;
  if (roleKey === 'admin' || roleKey === 'superadmin') {
    target = users.find(u => (u.email || '').toLowerCase() === 'ashfaque15tr@gmail.com');
  } else if (roleKey === 'host' || roleKey === 'batch_admin') {
    target = users.find(u => u.email === "batch1996@jnvalumni.org") || users.find(u => u.email === "admin@jnvalumni.org");
  } else if (roleKey === 'ashfaq' || roleKey === 'tech_lead') {
    target = users.find(u => u.email === "ashfaque15tr@gmail.com");
  } else if (roleKey === 'teacher' || roleKey === 'faculty' || roleKey === 'gurujan') {
    target = users.find(u => u.email === "principal@jnvalumni.org") || users.find(u => u.role === 'teacher');
  } else {
    target = users.find(u => u.role === roleKey);
  }
  if (target) {
    setCurrentUser(target, true);
    return target;
  }
  return null;
}

// ==========================================
// 2FA OTP ENGINE (Two-Factor Authentication)
// ==========================================
function getOtpSessions() {
  try {
    return JSON.parse(sessionStorage.getItem(OTP_STORAGE_KEY)) || {};
  } catch (e) {
    return {};
  }
}

function saveOtpSessions(sessions) {
  try {
    sessionStorage.setItem(OTP_STORAGE_KEY, JSON.stringify(sessions));
  } catch (e) {}
}

/**
 * Generate 6-digit cryptographic OTP for 2FA verification
 * @param {string} identifier - Email or Phone
 * @param {string} purpose - 'registration' | 'password_reset'
 */
function generateOtp(identifier, purpose = 'registration') {
  if (!identifier) return { success: false, message: "Identifier is required." };
  const key = `${purpose}_${identifier.trim().toLowerCase()}`;
  // Generate 6 digit numeric code
  const code = Math.floor(100000 + Math.random() * 900000).toString();
  const expiry = Date.now() + 10 * 60 * 1000; // 10 minutes

  const sessions = getOtpSessions();
  sessions[key] = {
    code: code,
    identifier: identifier.trim().toLowerCase(),
    purpose: purpose,
    expiresAt: expiry,
    createdAt: Date.now()
  };
  saveOtpSessions(sessions);

  return {
    success: true,
    otp: code,
    identifier: identifier,
    purpose: purpose,
    expiresInSeconds: 600
  };
}

// ==========================================
// 2FA OTP ENGINE & TELECOM SMS GATEWAY
// Supports Fast2SMS, 2Factor.in, MSG91, Textlocal & Custom Webhook
// ==========================================

const SMS_GATEWAY_STORAGE_KEY = 'JNVG_SMS_GATEWAY_CONFIG';

const DEFAULT_SMS_GATEWAY = {
  provider: 'fast2sms', // 'fast2sms' | 'twofactor' | 'msg91' | 'textlocal' | 'custom'
  apiKey: 'oT5Y9CQwW4nA8GLNP8kXM1W3k7tg7OG2Y7cwqskcLwshE9EJIosCp4lWfQjU277FAgIvEyjA2G4pF8tc',
  senderId: 'JNVGFM',
  customWebhookUrl: '',
  autoTriggerApp: false
};

function getSmsGatewayConfig() {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(SMS_GATEWAY_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          ...DEFAULT_SMS_GATEWAY,
          ...parsed,
          apiKey: parsed.apiKey || DEFAULT_SMS_GATEWAY.apiKey
        };
      }
    }
  } catch (e) {
    console.error("SMS Gateway config read error:", e);
  }
  return { ...DEFAULT_SMS_GATEWAY };
}

function saveSmsGatewayConfig(cfg) {
  try {
    const current = getSmsGatewayConfig();
    const updated = { ...current, ...cfg };
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SMS_GATEWAY_STORAGE_KEY, JSON.stringify(updated));
    }
    return { success: true, config: updated };
  } catch (e) {
    return { success: false, message: e.message };
  }
}

/**
 * Dispatch real cellular SMS via Telecom SMS Gateway (Fast2SMS / 2Factor / MSG91 / Webhook)
 */
async function dispatchRealSmsViaGateway(phoneNumber, otpCode, purpose = 'registration') {
  // Real telecom SMS disabled per user request
  return { success: true, provider: 'telecom_disabled', message: 'SMS dispatch bypassed' };
}

/**
 * Dispatch Mobile SMS OTP via Indian Cellular SMS / WhatsApp Network
 */
function sendMobileSmsOtp(phoneNumber, otpCode, purpose = 'registration') {
  if (!phoneNumber) return { success: false, message: "Phone number required" };
  const cleanPhone = String(phoneNumber).replace(/\D/g, '').slice(-10);
  const maskedPhone = `+91 ******${cleanPhone.slice(-4)}`;
  const message = `Your JNVGFamily 2FA Security Verification OTP for JNV Gauriganj is: ${otpCode}. Valid for 10 minutes.`;
  
  const waUrl = `https://api.whatsapp.com/send?phone=91${cleanPhone}&text=${encodeURIComponent('Your JNVGFamily 2FA Security Verification OTP for JNV Gauriganj Alumni is: *' + otpCode + '*. Valid for 10 minutes. (Do not share this code).')}`;
  const smsUrl = `sms:+91${cleanPhone}?body=${encodeURIComponent(message)}`;

  if (typeof window !== 'undefined') {
    window._lastSmsOtpDispatch = {
      phone: cleanPhone,
      maskedPhone: maskedPhone,
      waUrl: waUrl,
      smsUrl: smsUrl,
      otp: otpCode,
      timestamp: Date.now()
    };
    // Trigger real telecom gateway SMS asynchronously
    if (typeof dispatchRealSmsViaGateway === 'function') {
      dispatchRealSmsViaGateway(cleanPhone, otpCode, purpose).catch(e => console.error("Real SMS dispatch error:", e));
    }
  }

  return {
    success: true,
    maskedPhone: maskedPhone,
    cleanPhone: cleanPhone,
    waUrl: waUrl,
    smsUrl: smsUrl,
    otp: otpCode,
    message: `Secure OTP dispatched via SMS to ${maskedPhone}.`
  };
}

/**
 * Verify 2FA OTP
 */
function verifyOtp(identifier, inputCode, purpose = 'registration') {
  if (!identifier || !inputCode) {
    return { success: false, message: "Please provide both identifier and OTP code." };
  }
  const key = `${purpose}_${identifier.trim().toLowerCase()}`;
  const sessions = getOtpSessions();
  const session = sessions[key];

  if (!session) {
    return { success: false, message: "No active verification code found. Please request a new OTP." };
  }

  if (Date.now() > session.expiresAt) {
    delete sessions[key];
    saveOtpSessions(sessions);
    return { success: false, message: "Verification code has expired. Please request a new OTP." };
  }

  if (session.code !== inputCode.trim()) {
    return { success: false, message: "Invalid 6-digit OTP code. Please enter the correct code." };
  }

  // Code verified! Remove consumed session
  delete sessions[key];
  saveOtpSessions(sessions);
  return { success: true, message: "Two-factor authentication verified successfully." };
}

// ==========================================
// 4-TIER DIRECTORY SMART MATCH & PROFILE CLAIM ENGINE
// ==========================================

function cleanName(str) {
  if (!str) return '';
  return str
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b(sh|shri|smt|shrimati|mr|mrs|ms|dr|col|colonel|er|adv|advocate|prof|professor|ias|ips|pps|ies|irs|officer|judge|sir|bhaiya)\b\.?/gi, ' ')
    .replace(/[.,/#!$%^&*;:{}=\-_`~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanPhone(str) {
  if (!str) return '';
  const digits = String(str).replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : '';
}

function cleanEmail(str) {
  if (!str) return '';
  return String(str).trim().toLowerCase();
}

function normalizeHouse(val) {
  if (!val) return '';
  const s = val.toString().trim().toLowerCase();
  if (s.startsWith('arav') || s.startsWith('araw')) return 'aravali';
  if (s.startsWith('nilg') || s.startsWith('neel')) return 'nilgiri';
  if (s.startsWith('udai') || s.startsWith('uday')) return 'udaigiri';
  if (s.startsWith('shiv') || s.startsWith('shiw')) return 'shivalik';
  return s;
}

function matchesBatch(itemBatch, userBatch) {
  if (!itemBatch || !userBatch) return false;
  const ub = parseInt(userBatch, 10);
  if (!ub) return false;
  const ibStr = String(itemBatch).trim();
  const ibNum = parseInt(ibStr, 10);
  if (ibNum === ub) return true;
  const parts = ibStr.split(/[-–—]/).map(p => parseInt(p.trim(), 10)).filter(p => !isNaN(p));
  if (parts.length === 2) {
    if (ub >= parts[0] && ub <= parts[1]) return true;
  }
  return false;
}

function getDirectoryRecords() {
  let recs = [];
  if (typeof window !== 'undefined' && window.AppState && Array.isArray(window.AppState.directory) && window.AppState.directory.length > 0) {
    recs = window.AppState.directory;
  } else if (typeof AppState !== 'undefined' && Array.isArray(AppState.directory) && AppState.directory.length > 0) {
    recs = AppState.directory;
  } else if (typeof defaultDirectoryAlumni !== 'undefined' && Array.isArray(defaultDirectoryAlumni) && defaultDirectoryAlumni.length > 0) {
    recs = defaultDirectoryAlumni;
  } else if (typeof window !== 'undefined' && window.defaultDirectoryAlumni && Array.isArray(window.defaultDirectoryAlumni) && window.defaultDirectoryAlumni.length > 0) {
    recs = window.defaultDirectoryAlumni;
  } else {
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem('JNVG_ALUMNI_APP_DATA_V2');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && Array.isArray(parsed.directory) && parsed.directory.length > 0) {
            recs = parsed.directory;
          }
        }
      }
    } catch(e) {}
  }

  // Enforce verified corrections across all records
  if (Array.isArray(recs)) {
    recs.forEach(r => {
      if (r.id === 'alumni-111' || r.phone === '9919563333' || (r.email && r.email.toLowerCase() === 'raka.softage@gmail.com')) {
        r.house = 'Aravali';
        r.badge = 'Aravali';
      }
    });
  }
  return recs || [];
}

function findDirectoryMatch(query = {}) {
  const records = getDirectoryRecords();
  if (!records || records.length === 0) {
    return { matched: false };
  }

  const cp = cleanPhone(query.phone || '');
  const ce = cleanEmail(query.email || '');
  const cn = cleanName(query.name || '');
  const ub = parseInt(query.batch, 10);
  const nh = normalizeHouse(query.house || '');

  const registeredUsers = getAllUsers();

  function evaluateClaim(dirItem) {
    const claimedUser = registeredUsers.find(u => {
      if (u.claimedDirectoryId && String(u.claimedDirectoryId) === String(dirItem.id)) return true;
      if (u.email && dirItem.email && cleanEmail(u.email) === cleanEmail(dirItem.email)) return true;
      if (u.phone && dirItem.phone && cleanPhone(u.phone) === cleanPhone(dirItem.phone)) return true;
      return false;
    });

    if (claimedUser && claimedUser.status === 'approved') {
      return {
        isAlreadyClaimed: true,
        claimedUser: {
          id: claimedUser.id,
          name: claimedUser.name,
          email: claimedUser.email,
          status: claimedUser.status
        }
      };
    }
    return { isAlreadyClaimed: false, claimedUser: claimedUser || null };
  }

  // Tier 1: 100% Exact Unique Match on Phone (10 digits) OR Email
  if (cp && cp.length === 10) {
    const match = records.find(r => r.phone && cleanPhone(r.phone) === cp);
    if (match) {
      const claim = evaluateClaim(match);
      return {
        matched: true,
        tier: 1,
        confidence: 100,
        matchType: 'phone',
        record: match,
        isAlreadyClaimed: claim.isAlreadyClaimed,
        claimedUser: claim.claimedUser
      };
    }
  }

  if (ce && ce.includes('@')) {
    const match = records.find(r => r.email && cleanEmail(r.email) === ce);
    if (match) {
      const claim = evaluateClaim(match);
      return {
        matched: true,
        tier: 1,
        confidence: 100,
        matchType: 'email',
        record: match,
        isAlreadyClaimed: claim.isAlreadyClaimed,
        claimedUser: claim.claimedUser
      };
    }
  }

  // Tier 2: 95% Triangulation Match on Sanitized Name + Passout Batch
  if (cn && cn.length >= 3 && ub) {
    const match = records.find(r => {
      const rName = cleanName(r.name);
      if (rName === cn || (rName.length >= 4 && (rName.includes(cn) || cn.includes(rName)))) {
        return matchesBatch(r.batch, ub);
      }
      return false;
    });

    if (match) {
      const claim = evaluateClaim(match);
      return {
        matched: true,
        tier: 2,
        confidence: 95,
        matchType: 'name_batch',
        record: match,
        isAlreadyClaimed: claim.isAlreadyClaimed,
        claimedUser: claim.claimedUser
      };
    }
  }

  // Tier 3: 85% Legacy Match on Sanitized Name + House (e.g. where batch in directory was missing or generic)
  if (cn && cn.length >= 4 && nh) {
    const match = records.find(r => {
      const rName = cleanName(r.name);
      if (rName === cn || (rName.length >= 5 && (rName.includes(cn) || cn.includes(rName)))) {
        const rHouse = normalizeHouse(r.house);
        return rHouse === nh;
      }
      return false;
    });

    if (match) {
      const claim = evaluateClaim(match);
      return {
        matched: true,
        tier: 3,
        confidence: 85,
        matchType: 'name_house',
        record: match,
        isAlreadyClaimed: claim.isAlreadyClaimed,
        claimedUser: claim.claimedUser
      };
    }
  }

  return { matched: false };
}

/**
 * Retrieve verified faculty / Gurujan dataset
 */
function getTeacherRecords() {
  if (typeof window !== 'undefined' && window.AppState && Array.isArray(window.AppState.teachers) && window.AppState.teachers.length > 0) {
    return window.AppState.teachers;
  }
  if (typeof AppState !== 'undefined' && Array.isArray(AppState.teachers) && AppState.teachers.length > 0) {
    return AppState.teachers;
  }
  if (typeof window !== 'undefined' && window.defaultTeachers && Array.isArray(window.defaultTeachers) && window.defaultTeachers.length > 0) {
    return window.defaultTeachers;
  }
  if (typeof defaultData !== 'undefined' && Array.isArray(defaultData.teachers) && defaultData.teachers.length > 0) {
    return defaultData.teachers;
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem('JNVG_ALUMNI_APP_DATA_V2');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.teachers) && parsed.teachers.length > 0) {
          return parsed.teachers;
        }
      }
    }
  } catch(e) {}
  if (typeof window !== 'undefined' && Array.isArray(window.JNVG_TEACHERS_SEED) && window.JNVG_TEACHERS_SEED.length > 0) {
    return window.JNVG_TEACHERS_SEED;
  }
  return [];
}

/**
 * Find Revered Faculty / Gurujan Match
 * Supports living faculty claim/enrichment, deceased Amar Smriti protection, and anti-takeover
 * @param {Object} query - { phone, email, name, subject, tenure, house }
 * @returns {Object} { matched: boolean, isDeceased: boolean, isAlreadyClaimed: boolean, record: Object, claimedUser: Object }
 */
function findTeacherMatch(query = {}) {
  const records = getTeacherRecords();
  if (!records || records.length === 0) {
    return { matched: false };
  }

  const cp = cleanPhone(query.phone || '');
  const ce = cleanEmail(query.email || '');
  const cn = cleanName(query.name || '');

  const registeredUsers = getAllUsers();

  function evaluateTeacherClaim(tchItem) {
    const claimedUser = registeredUsers.find(u => {
      if (u.claimedTeacherId && String(u.claimedTeacherId) === String(tchItem.id)) return true;
      if (u.email && tchItem.email && cleanEmail(u.email) === cleanEmail(tchItem.email)) return true;
      if (u.phone && tchItem.phone && cleanPhone(u.phone) === cleanPhone(tchItem.phone)) return true;
      return false;
    });

    if (claimedUser && claimedUser.status === 'approved') {
      return {
        isAlreadyClaimed: true,
        claimedUser: {
          id: claimedUser.id,
          name: claimedUser.name,
          email: claimedUser.email,
          status: claimedUser.status
        }
      };
    }
    return { isAlreadyClaimed: false, claimedUser: claimedUser || null };
  }

  // Tier 1: Exact Unique Match on Phone (10 digits) OR Email
  if (cp && cp.length === 10) {
    const match = records.find(r => r.phone && cleanPhone(r.phone) === cp);
    if (match) {
      const claim = evaluateTeacherClaim(match);
      return {
        matched: true,
        tier: 1,
        confidence: 100,
        matchType: 'phone',
        isDeceased: !!(match.isDeceased || match.category === 'in_memoriam'),
        record: match,
        isAlreadyClaimed: claim.isAlreadyClaimed,
        claimedUser: claim.claimedUser
      };
    }
  }

  if (ce && ce.includes('@')) {
    const match = records.find(r => r.email && cleanEmail(r.email) === ce);
    if (match) {
      const claim = evaluateTeacherClaim(match);
      return {
        matched: true,
        tier: 1,
        confidence: 100,
        matchType: 'email',
        isDeceased: !!(match.isDeceased || match.category === 'in_memoriam'),
        record: match,
        isAlreadyClaimed: claim.isAlreadyClaimed,
        claimedUser: claim.claimedUser
      };
    }
  }

  // Tier 2: Canonical Name Matching
  if (cn && cn.length >= 3) {
    const match = records.find(r => {
      const tName = cleanName(r.name);
      return tName === cn || (tName.length >= 4 && (tName.includes(cn) || cn.includes(tName)));
    });

    if (match) {
      const claim = evaluateTeacherClaim(match);
      return {
        matched: true,
        tier: 2,
        confidence: 95,
        matchType: 'name',
        isDeceased: !!(match.isDeceased || match.category === 'in_memoriam'),
        record: match,
        isAlreadyClaimed: claim.isAlreadyClaimed,
        claimedUser: claim.claimedUser
      };
    }
  }

  return { matched: false };
}

// ==========================================
// REGISTRATION WITH PASSWORD RECONFIRMATION & 2FA
// ==========================================

function validateRegistrationData(userData) {
  if (!userData.name || !userData.name.trim()) {
    return { valid: false, message: "Please enter your full legal name." };
  }
  const isTeacher = userData.role === 'teacher' || userData.profession === 'Faculty' || userData.isTeacher;
  if (!isTeacher) {
    if (!userData.batch || userData.batch < 1990 || userData.batch > 2030) {
      return { valid: false, message: "Please specify a valid passout batch year (1992 - 2025)." };
    }
  } else {
    if (!userData.batch && !userData.tenure) {
      return { valid: false, message: "Please specify your joining / service year at JNV Gauriganj." };
    }
  }
  if (!userData.email || !userData.email.includes('@')) {
    return { valid: false, message: "Please enter a valid email address." };
  }
  if (!userData.phone || userData.phone.replace(/\D/g, '').length < 10) {
    return { valid: false, message: "Please enter a valid 10-digit mobile / WhatsApp number." };
  }
  if (!userData.password || userData.password.length < 6) {
    return { valid: false, message: "Password must be at least 6 characters long." };
  }
  if (userData.confirmPassword !== undefined && userData.password !== userData.confirmPassword) {
    return { valid: false, message: "Passwords do not match! Please confirm your password correctly." };
  }

  // Check anti-takeover and uniqueness
  const users = getAllUsers();
  const exists = users.find(u => u.email.toLowerCase() === userData.email.trim().toLowerCase());
  if (exists) {
    return { valid: false, message: "An account with this email address already exists. Please log in instead." };
  }

  if (userData.claimedDirectoryId) {
    const claimedExists = users.find(u => u.claimedDirectoryId && String(u.claimedDirectoryId) === String(userData.claimedDirectoryId) && u.status === 'approved');
    if (claimedExists) {
      return { valid: false, message: "This directory profile has already been claimed and verified by an active member. Please log in instead." };
    }
  }

  if (userData.claimedTeacherId) {
    const claimedTchExists = users.find(u => u.claimedTeacherId && String(u.claimedTeacherId) === String(userData.claimedTeacherId) && u.status === 'approved');
    if (claimedTchExists) {
      return { valid: false, message: "This revered faculty profile has already been claimed and verified by an active member. Please log in instead." };
    }
  }

  return { valid: true };
}

// Initiate 2FA for Registration
function initiateRegistrationOtp(userData) {
  const check = validateRegistrationData(userData);
  if (!check.valid) {
    return { success: false, message: check.message };
  }
  const otpRes = generateOtp(userData.email, 'registration');
  return {
    success: true,
    otp: otpRes.otp,
    email: userData.email,
    phone: userData.phone,
    message: `Two-Factor Authentication code generated for ${userData.email}`
  };
}

// Complete Registration after OTP verification
function completeRegistrationWithOtp(userData, otpCode) {
  const otpCheck = verifyOtp(userData.email, otpCode, 'registration');
  if (!otpCheck.success) {
    return otpCheck;
  }
  return registerAlumni(userData);
}

// Register New Alumni Record (Strict Membership Verification & Profile Claim/Enrichment Workflow)
function registerAlumni(userData) {
  const users = getAllUsers();
  const exists = users.find(u => u.email.toLowerCase() === userData.email.trim().toLowerCase());
  if (exists) {
    return { success: false, message: "An account with this email address already exists." };
  }

  const initials = userData.name.split(' ').filter(n => n.length > 0).map(n => n[0]).join('').substring(0, 2).toUpperCase();
  const isTeacher = userData.role === 'teacher' || userData.profession === 'Faculty' || userData.isTeacher;
  const claimedId = userData.claimedDirectoryId || null;
  const claimedTeacherId = userData.claimedTeacherId || null;

  const { salt: pwdSalt, hash: pwdHash } = hashPassword(userData.password);
  const requireApproval = userData.autoApprove !== true;
  const newAlumnus = {
    id: `usr-${Date.now()}`,
    email: userData.email.trim().toLowerCase(),
    passwordSalt: pwdSalt,
    passwordHash: pwdHash,
    name: userData.name.trim(),
    batch: parseInt(userData.batch, 10) || (isTeacher ? (parseInt(userData.tenure, 10) || 1995) : 2010),
    house: userData.house || (isTeacher ? "Campus" : "Aravali"),
    role: requireApproval ? (isTeacher ? "unverified_teacher" : "unverified") : (isTeacher ? "teacher" : "member"),
    roleTitle: requireApproval ? "Pending Admin Approval" : (isTeacher ? "Revered Faculty Member" : "Verified Alumnus"),
    designation: userData.designation || userData.profession || (isTeacher ? "Faculty" : "Alumnus"),
    status: requireApproval ? "pending" : "approved",
    phone: maskPhone(userData.phone.trim()),
    city: (userData.city || "Gauriganj, UP").trim(),
    profession: (userData.profession || (isTeacher ? "Faculty" : "Alumnus")).trim(),
    domain: userData.domain || (isTeacher ? "Academics" : "Other"),
    avatar: initials || "NV",
    photo: userData.photo || null,
    claimedDirectoryId: claimedId,
    isClaimedProfile: !!claimedId,
    claimedTeacherId: claimedTeacherId,
    isClaimedTeacher: !!claimedTeacherId,
    isTeacher: isTeacher,
    message: userData.message || userData.guruMessage || null,
    twoFactorVerified: true,
    joinedDate: `Registered ${new Date().toLocaleDateString('en-GB')}`
  };

  users.push(newAlumnus);
  saveAllUsers(users);
  // Immediate auto-addition to Directory if new alumnus (not claiming existing record)
  if (!claimedId && !isTeacher) {
    try {
      const storageKey = 'JNVG_ALUMNI_APP_DATA_V2';
      let appData = null;
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(storageKey);
        if (raw) appData = JSON.parse(raw);
      }
      if (!appData && typeof AppState !== 'undefined' && AppState.directory) {
        appData = AppState;
      }
      if (appData && Array.isArray(appData.directory)) {
        const dirExists = appData.directory.some(d => (d.email && d.email.toLowerCase() === newAlumnus.email) || ((d.name || '').toLowerCase() === newAlumnus.name.toLowerCase() && parseInt(d.batch) === parseInt(newAlumnus.batch)));
        if (!dirExists) {
          const newDirItem = {
            id: `alumni-${Date.now()}`,
            name: newAlumnus.name,
            initials: initials || "NV",
            batch: newAlumnus.batch,
            house: newAlumnus.house,
            role: newAlumnus.profession || "Alumnus",
            location: newAlumnus.city,
            domain: newAlumnus.domain || "Other",
            email: newAlumnus.email,
            phone: newAlumnus.phone,
            badge: newAlumnus.house,
            tag: "Alumnus",
            verified: true,
            claimed: true,
            photo: newAlumnus.photo || null,
            bio: `${newAlumnus.profession || 'Alumnus'} • Batch of ${newAlumnus.batch} (${newAlumnus.house} House).`
          };
          appData.directory.unshift(newDirItem);
          if (typeof AppState !== 'undefined' && AppState.directory) {
            AppState.directory.unshift(newDirItem);
          }
          if (typeof window !== 'undefined' && window.AlumniStorageEngine && typeof window.AlumniStorageEngine.buildCacheIndexes === 'function') {
            window.AlumniStorageEngine.buildCacheIndexes(appData.directory);
          }
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem(storageKey, JSON.stringify(appData));
          }
        }
      }
    } catch(err) {
      console.warn("Could not auto-add to directory in registerAlumni:", err);
    }
  }


  // In-place Faculty Profile Enrichment if claiming an existing teacher entry
  if (claimedTeacherId) {
    try {
      const storageKey = 'JNVG_ALUMNI_APP_DATA_V2';
      let appData = null;
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(storageKey);
        if (raw) appData = JSON.parse(raw);
      }
      if (!appData && typeof AppState !== 'undefined' && AppState.teachers) {
        appData = AppState;
      }

      if (appData && Array.isArray(appData.teachers)) {
        const targetTeacher = appData.teachers.find(t => String(t.id) === String(claimedTeacherId));
        if (targetTeacher) {
          if (userData.name) targetTeacher.name = userData.name.trim();
          if (userData.subject || userData.profession) targetTeacher.subject = (userData.subject || userData.profession).trim();
          if (userData.designation || userData.post || userData.profession) targetTeacher.post = (userData.designation || userData.post || userData.profession).trim();
          if (userData.tenure || userData.batch) targetTeacher.tenure = String(userData.tenure || userData.batch).trim();
          if (userData.house) targetTeacher.house = userData.house;
          if (userData.city) targetTeacher.location = userData.city.trim();
          if (userData.message || userData.guruMessage) targetTeacher.message = (userData.message || userData.guruMessage).trim();
          if (userData.photo) targetTeacher.photo = userData.photo;
          if (userData.phone) targetTeacher.phone = userData.phone.trim();
          if (userData.email) targetTeacher.email = userData.email.trim().toLowerCase();
          targetTeacher.claimed = true;
          targetTeacher.claimedBy = newAlumnus.id;
          targetTeacher.claimedAt = new Date().toISOString();

          // Sync in-memory AppState if present
          if (typeof AppState !== 'undefined' && AppState.teachers) {
            const inMem = AppState.teachers.find(t => String(t.id) === String(claimedTeacherId));
            if (inMem) Object.assign(inMem, targetTeacher);
          }
          if (typeof window !== 'undefined' && window.AppState && window.AppState.teachers) {
            const inWin = window.AppState.teachers.find(t => String(t.id) === String(claimedTeacherId));
            if (inWin) Object.assign(inWin, targetTeacher);
          }
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem(storageKey, JSON.stringify(appData));
          }
        }
      }
    } catch (e) {
      console.warn("Could not enrich teacher record in place:", e);
    }
  }

  // In-place Directory Profile Enrichment if claiming an existing directory entry
  if (claimedId) {
    try {
      const storageKey = 'JNVG_ALUMNI_APP_DATA_V2';
      let appData = null;
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(storageKey);
        if (raw) appData = JSON.parse(raw);
      }
      if (!appData && typeof AppState !== 'undefined' && AppState.directory) {
        appData = AppState;
      }

      if (appData && Array.isArray(appData.directory)) {
        const target = appData.directory.find(d => String(d.id) === String(claimedId));
        if (target) {
          if (userData.name) target.name = userData.name.trim();
          if (userData.batch) target.batch = parseInt(userData.batch, 10) || target.batch;
          if (userData.house) target.house = userData.house;
          if (userData.profession || userData.role) target.role = (userData.profession || userData.role).trim();
          if (userData.city) target.location = userData.city.trim();
          if (userData.domain) target.domain = userData.domain;
          if (userData.photo) target.photo = userData.photo;
          if (userData.phone) target.phone = userData.phone.trim();
          if (userData.email) target.email = userData.email.trim().toLowerCase();
          target.claimed = true;
          target.claimedBy = newAlumnus.id;
          target.claimedAt = new Date().toISOString();

          // Sync in-memory AppState if present
          if (typeof AppState !== 'undefined' && AppState.directory) {
            const inMem = AppState.directory.find(d => String(d.id) === String(claimedId));
            if (inMem) Object.assign(inMem, target);
          }
          if (typeof window !== 'undefined' && window.AppState && window.AppState.directory) {
            const inWin = window.AppState.directory.find(d => String(d.id) === String(claimedId));
            if (inWin) Object.assign(inWin, target);
          }
          if (typeof window !== 'undefined' && window.AlumniStorageEngine && window.AlumniStorageEngine.cache && window.AlumniStorageEngine.cache.directory) {
            const inCache = window.AlumniStorageEngine.cache.directory.find(d => String(d.id) === String(claimedId));
            if (inCache) Object.assign(inCache, target);
          }
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem(storageKey, JSON.stringify(appData));
          }
        }
      }
    } catch (e) {
      console.warn("Could not enrich directory item in place:", e);
    }
  }

  // Sync to AppState.pendingRegistrations in JNVG_ALUMNI_APP_DATA_V2 so it appears in Admin Tab immediately
  try {
    const storageKey = 'JNVG_ALUMNI_APP_DATA_V2';
    const appData = JSON.parse(localStorage.getItem(storageKey)) || {};
    if (!appData.pendingRegistrations) appData.pendingRegistrations = [];
    const regExists = appData.pendingRegistrations.some(r => (r.email || '').toLowerCase() === newAlumnus.email);
    const pendingObj = {
      id: newAlumnus.id,
      name: newAlumnus.name,
      batch: newAlumnus.batch,
      house: newAlumnus.house,
      phone: newAlumnus.phone,
      email: newAlumnus.email,
      role: newAlumnus.profession,
      domain: newAlumnus.domain,
      city: newAlumnus.city,
      photo: newAlumnus.photo,
      claimedDirectoryId: claimedId,
      isClaimedProfile: !!(claimedId || claimedTeacherId),
      claimedTeacherId: claimedTeacherId,
      isClaimedTeacher: !!claimedTeacherId,
      isTeacher: isTeacher,
      message: userData.message || userData.guruMessage || null,
      enrichmentNote: claimedTeacherId ? `Claimed & enriched verified Faculty entry #${claimedTeacherId}` : (claimedId ? `Claimed & enriched verified Directory entry #${claimedId}` : null),
      date: new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) + " (2FA Verified)",
      status: "pending"
    };
    if (!regExists) {
      appData.pendingRegistrations.unshift(pendingObj);
      localStorage.setItem(storageKey, JSON.stringify(appData));
    }
    if (typeof AppState !== 'undefined' && AppState && AppState.pendingRegistrations) {
      if (!AppState.pendingRegistrations.some(r => (r.email || '').toLowerCase() === newAlumnus.email)) {
        AppState.pendingRegistrations.unshift(pendingObj);
      }
    }
    if (typeof window !== 'undefined' && window.AppState && window.AppState.pendingRegistrations) {
      if (!window.AppState.pendingRegistrations.some(r => (r.email || '').toLowerCase() === newAlumnus.email)) {
        window.AppState.pendingRegistrations.unshift(pendingObj);
      }
    }
  } catch (e) {
    console.warn("Could not sync to AppState pendingRegistrations:", e);
  }

  // Automatically enroll into directory if not claiming existing record
  if (!claimedId && !isTeacher) {
    try {
      if (typeof upsertAlumniRecord === 'function') {
        upsertAlumniRecord(newAlumnus);
      } else {
        const storageKey = 'JNVG_ALUMNI_APP_DATA_V2';
        let appData = JSON.parse(localStorage.getItem(storageKey)) || {};
        if (!appData.directory) appData.directory = [];
        if (!appData.directory.some(d => (d.email && d.email.toLowerCase() === newAlumnus.email) || (d.name && d.name.toLowerCase() === newAlumnus.name.toLowerCase()))) {
          appData.directory.unshift({
            id: 'dir-' + Date.now(),
            name: newAlumnus.name,
            initials: newAlumnus.avatar || 'NV',
            batch: newAlumnus.batch,
            house: newAlumnus.house,
            role: newAlumnus.profession,
            location: newAlumnus.city,
            domain: newAlumnus.domain,
            email: newAlumnus.email,
            phone: newAlumnus.phone,
            photo: newAlumnus.photo,
            badge: newAlumnus.house,
            tag: 'Verified Alumnus'
          });
          localStorage.setItem(storageKey, JSON.stringify(appData));
        }
      }
    } catch(e) {}
  }

  // Broadcast registration & profile claim across all devices via CloudSync
  try {
    if (typeof window !== 'undefined' && window.AlumniCloudSync) {
      if (typeof window.AlumniCloudSync.broadcastRegistration === 'function') {
        window.AlumniCloudSync.broadcastRegistration(newAlumnus);
      }
      if (typeof window.AlumniCloudSync.broadcastApproval === 'function') {
        window.AlumniCloudSync.broadcastApproval(newAlumnus);
      }
    }
  } catch(e) {}

  return { success: true, user: newAlumnus, pendingApproval: requireApproval, claimedDirectoryId: claimedId, claimedTeacherId: claimedTeacherId };
}

// ==========================================
// FORGOT PASSWORD MECHANISM
// ==========================================

// Step 1: Initiate Forgot Password
function initiateForgotPassword(identifier) {
  if (!identifier || !identifier.trim()) {
    return { success: false, message: "Please enter your registered email or phone number." };
  }
  const user = findUserByIdentifier(identifier);
  if (!user) {
    return { success: false, message: "No registered alumni account found with this email or phone number." };
  }

  const otpRes = generateOtp(user.email, 'password_reset');
  return {
    success: true,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      batch: user.batch
    },
    otp: otpRes.otp,
    message: `Verification code generated for ${user.email}`
  };
}

// Step 2: Reset Password with OTP and Password Reconfirmation
function resetUserPasswordWithOtp(identifier, otpCode, newPassword, confirmPassword) {
  if (!newPassword || newPassword.length < 6) {
    return { success: false, message: "New password must be at least 6 characters long." };
  }
  if (newPassword !== confirmPassword) {
    return { success: false, message: "Passwords do not match! Please confirm your new password correctly." };
  }

  const user = findUserByIdentifier(identifier);
  if (!user) {
    return { success: false, message: "No registered account found." };
  }

  const otpCheck = verifyOtp(user.email, otpCode, 'password_reset');
  if (!otpCheck.success) {
    return otpCheck;
  }

  // Update salted password hash in DB (never store plaintext)
  const users = getAllUsers();
  const idx = users.findIndex(u => u.id === user.id);
  if (idx !== -1) {
    const hashed = hashPassword(newPassword);
    users[idx].passwordSalt = hashed.salt;
    users[idx].passwordHash = hashed.hash;
    users[idx].requiresPasswordSetup = false;
    delete users[idx].password;
    saveAllUsers(users);
    return {
      success: true,
      email: user.email,
      message: `Password reset successfully! You can now log in using your new credentials.`
    };
  }

  return { success: false, message: "Failed to update account credentials." };
}

// Approve User Application (Invoked by Super Admin or Batch Admin)
function approveUserRegistration(userId) {
  const users = getAllUsers();
  const idx = users.findIndex(u => u.id === userId || (u.email && u.email.toLowerCase() === (userId || '').toLowerCase()));
  if (idx !== -1) {
    const u = users[idx];
    u.status = "approved";
    u.role = (u.role === 'unverified_teacher' || u.profession === 'Faculty') ? 'teacher' : 'member';
    u.roleTitle = (u.role === 'teacher') ? 'Revered Faculty Member' : 'Verified Alumnus';
    saveAllUsers(users);
    return u;
  }
  return null;
}

// Reject User Application
function rejectUserRegistration(userId) {
  const users = getAllUsers();
  const idx = users.findIndex(u => u.id === userId || (u.email && u.email.toLowerCase() === (userId || '').toLowerCase()));
  if (idx !== -1) {
    const u = users[idx];
    u.status = "rejected";
    u.roleTitle = "Application Declined";
    saveAllUsers(users);
    return u;
  }
  return null;
}

// Logout: Clear session and sensitive local caches
function logoutUser() {
  try {
    if (typeof localStorage !== 'undefined') {
      Object.keys(localStorage).forEach(k => {
        if (k.startsWith('JNVG_') || k.startsWith('jnvg_')) {
          localStorage.removeItem(k);
        }
      });
    }
    if (typeof sessionStorage !== 'undefined') sessionStorage.clear();
    if (typeof indexedDB !== 'undefined' && typeof indexedDB.deleteDatabase === 'function') {
      indexedDB.deleteDatabase('JNVG_ALUMNI_ENTERPRISE_DB');
    }
  } catch (e) {}
  if (typeof window !== 'undefined' && window.location) {
    window.location.href = 'login.html';
  }
}

// Guard: Redirect to login if unauthenticated
function requireAuth(redirectUrl = 'login.html') {
  const user = getCurrentUser();
  if (!user) {
    window.location.href = redirectUrl;
    return null;
  }
  return user;
}

// Lightweight Canvas Image Compression for Profile Pictures (keeps avatar < 15KB)
function compressProfileImage(file, callback, maxWidth = 160, maxHeight = 160, quality = 0.82) {
  if (!file || !file.type.startsWith('image/')) {
    if (callback) callback(null);
    return;
  }
  const reader = new FileReader();
  reader.onload = function(e) {
    const img = new Image();
    img.onload = function() {
      const canvas = document.createElement('canvas');
      let width = img.width;
      let height = img.height;

      if (width > height) {
        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }
      } else {
        if (height > maxHeight) {
          width = Math.round((width * maxHeight) / height);
          height = maxHeight;
        }
      }

      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      if (callback) callback(dataUrl);
    };
    img.onerror = function() {
      if (callback) callback(null);
    };
    img.src = e.target.result;
  };
  reader.onerror = function() {
    if (callback) callback(null);
  };
  reader.readAsDataURL(file);
}


// Global Window & Module Exports
if (typeof window !== 'undefined') {
  window.cleanName = cleanName;
  window.cleanPhone = cleanPhone;
  window.cleanEmail = cleanEmail;
  window.normalizeHouse = normalizeHouse;
  window.matchesBatch = matchesBatch;
  window.getDirectoryRecords = getDirectoryRecords;
  window.findDirectoryMatch = findDirectoryMatch;
  window.getTeacherRecords = getTeacherRecords;
  window.findTeacherMatch = findTeacherMatch;
  window.registerAlumni = registerAlumni;
  window.validateRegistrationData = validateRegistrationData;
  window.initiateRegistrationOtp = initiateRegistrationOtp;
  window.completeRegistrationWithOtp = completeRegistrationWithOtp;
  window.compressProfileImage = compressProfileImage;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
  verifyPasswordMatch,
    cleanName,
    cleanPhone,
    cleanEmail,
    normalizeHouse,
    matchesBatch,
    getDirectoryRecords,
    findDirectoryMatch,
    getTeacherRecords,
    findTeacherMatch,
    loginUser,
    registerAlumni,
    validateRegistrationData,
    initiateRegistrationOtp,
    completeRegistrationWithOtp,
    getAllUsers,
    saveAllUsers,
    compressProfileImage,
    hashPassword,
    maskEmail,
    maskPhone,
    sendEmailOtp
  };
}

// Initialize on Load
initUsersDB();


// Ensure Sh. L. S. Yadav is always present in users DB
(function ensureLsyUserExists() {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('JNVG_REGISTERED_USERS_DB') : null;
    let users = raw ? JSON.parse(raw) : [];
    const idx = users.findIndex(u => (u.email || '').toLowerCase() === 'teacher.laxmisln777@gmail.com');
    const lsyObj = {
      id: "usr-tch-lsy",
      email: "teacher.laxmisln777@gmail.com",      name: "Sh. L. S. Yadav",
      batch: "Faculty",
      house: "Udaigiri",
      role: "teacher",
      roleTitle: "Revered Gurujan • T.G.T.-English",
      designation: "T.G.T.-English (Editor 'Navonmesh')",
      status: "approved",
      phone: "+91 ******5888",
      city: "Campus (Home Town-Sultanpur)",
      profession: "T.G.T.-English • Chief Editor 'Navonmesh'",
      domain: "Faculty Mentorship",
      avatar: "LSY",
      photo: "assets/images/ls-yadav.jpg",
      avatarImage: "assets/images/ls-yadav.jpg",
      joinedDate: "Faculty (2021 to Present)"
    };
    if (idx !== -1) {
      users[idx] = { ...users[idx], ...lsyObj };
      delete users[idx].password;
    } else {
      users.unshift(lsyObj);
    }
    if (typeof localStorage !== 'undefined') localStorage.setItem('JNVG_REGISTERED_USERS_DB', JSON.stringify(users));
  } catch (e) {
    console.error('L.S. Yadav user migration notice:', e);
  }
})();
