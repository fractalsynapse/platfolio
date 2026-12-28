export const enrollmentScenarios={
  'enroll-invitation':{world:'spoke',phase:'invitation',access:'invite'},
  'enroll-denied':{world:'spoke',phase:'denied',access:'closed'},
  'enroll-accept':{world:'spoke',phase:'accept',access:'invite'},
  'enroll-entry':{world:'spoke',phase:'entry',access:'closed'},
  'enroll-projects':{world:'spoke',phase:'projects',access:'invite'},
  'enroll-registration':{world:'spoke',phase:'registration',access:'public'},
  'enroll-email':{world:'spoke',phase:'email',access:'public'},
  'enroll-verify':{world:'spoke',phase:'verify',access:'invite'},
  'enroll-register':{world:'spoke',phase:'register',access:'public'},
  'enroll-create':{world:'spoke',phase:'create',access:'invite'},
  'enroll-login':{world:'spoke',phase:'login',access:'invite'},
} as const;
