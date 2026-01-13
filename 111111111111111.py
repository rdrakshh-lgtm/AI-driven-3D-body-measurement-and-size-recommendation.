
'''#temperature  alter system 
temp=int(input("enter the temp"))
if(temp>30):
    print ("heat alert!")
elif(temp<5):
    print("cold alert")
else:
    print("normal weather")


#student grading system
score=int(input("enter the score"))
if(score>90):
    print("A")
elif(score,80,89):
    print("B")
elif(score,70,79):
    print("C")
elif(score,60,69):
    print("D")
else:
    print("F")

amount=int(input("enter the number" ))
if(amount/100):
    print("please collect ur cash")
else:
    print("enter thr amount in multiple of 100")

age=int(input("enter the age"))
if(age<=5):
   print("free")
elif(5<=age<=18):
    print("50% Discount")
elif(19<=age<=60):
     print("full price")
elif(age>60):
 print("senior citizen")

password=input("enter the password")
if(password=="silent"):
    print("correct")
    break;
else:
    print("try again")


#find largest of three numbers
num1=int(input("enter the first num"))
num2=int(input("enter the second num"))
num3=int(input("enter the third num"))
if (num1 >= num2 and num1 >= num3):
    print(largest = num1)
elif (num2 >= num1 and num2 >= num3):
   print(largest = num2)
else:
   print(largest = num3)'''

#even odd analyser
num=["1 2 3 4 5 6 7 8 9 0"]

     
if(num % 2 ==0):
    print(even)
else:
    print(odd)
  